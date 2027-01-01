import { Router } from "../router";
import mongoose from "mongoose";
import { z } from "zod";

import { getAiConfig, memberView } from "../lib/aiAccess";
import type { AiAccess } from "../lib/aiAccess";
import { activeEmailProvider } from "../lib/brevo";
import { HttpError } from "../lib/http";
import { activeProvider } from "../lib/payments";
import { cancelSubscription } from "../lib/subscriptions";
import { authenticate, requireAdmin } from "../middleware/auth";
import { AiMember } from "../models/AiMember";
import { AiSettings } from "../models/AiSettings";
import { Order } from "../models/Order";

export const aiAdminRouter = Router();
aiAdminRouter.use(authenticate, requireAdmin);

const DAY_MS = 24 * 60 * 60 * 1000;

aiAdminRouter.get(
  "/settings",
  async (_req, res) => {
    res.json({ settings: await getAiConfig() });
  },
);

const settingsSchema = z.object({
  calculatorEnabled: z.coerce.boolean(),
  passName: z.string().trim().min(2, "Give the pass a name."),
  passPrice: z.coerce.number().int("Price must be whole rupees.").min(1, "Price must be at least ₹1."),
  passDays: z.coerce.number().int().min(1, "The pass must last at least a day.").max(3650),
  autoRenewEnabled: z.coerce.boolean(),
  intlPricingEnabled: z.coerce.boolean(),
  intlMultiplier: z.coerce.number().min(1, "International price can't be below the Indian price.").max(10),
});

aiAdminRouter.put(
  "/settings",
  async (req, res) => {
    const parsed = settingsSchema.safeParse(req.body);
    if (!parsed.success) throw new HttpError(400, parsed.error.issues[0]?.message ?? "Check the settings and try again.");
    await AiSettings.findOneAndUpdate({ key: "ai" }, { ...parsed.data, key: "ai" }, { upsert: true });
    res.json({ settings: await getAiConfig() });
  },
);

/** Mongo conditions matching `accessFor` — keep the two in step. */
function accessFilter(access: AiAccess, now: Date): Record<string, unknown> {
  return access === "pass" ? { passExpiresAt: { $gt: now } } : { passExpiresAt: { $not: { $gt: now } } };
}

const ACCESS_VALUES: AiAccess[] = ["pass", "locked"];

/** Sales arrive in several currencies; totals are in rupees. Orders from before then were all ₹. */
const inr = { $ifNull: ["$amountInr", "$amount"] };

/** Every member, newest first, plus the numbers the admin page leads with. `status` narrows to one access state. */
aiAdminRouter.get(
  "/members",
  async (req, res) => {
    const q = String(req.query.q ?? "").trim();
    const status = String(req.query.status ?? "") as AiAccess;
    const now = new Date();
    const filter: Record<string, unknown> = {};
    if (ACCESS_VALUES.includes(status)) Object.assign(filter, accessFilter(status, now));
    if (q) {
      const rx = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
      filter.$or = [{ phone: rx }, { name: rx }, { email: rx }];
    }
    const [config, docs, total, activePasses, revenue] = await Promise.all([
      getAiConfig(),
      AiMember.find(filter).sort({ createdAt: -1 }).limit(500).lean(),
      AiMember.countDocuments({}),
      AiMember.countDocuments({ passExpiresAt: { $gt: now } }),
      Order.aggregate<{ total: number }>([
        { $match: { kind: "ai_pass", status: "paid" } },
        { $group: { _id: null, total: { $sum: inr } } },
      ]),
    ]);
    res.json({
      summary: { members: total, activePasses, revenue: revenue[0]?.total ?? 0 },
      members: docs.map((d) => memberView(d, config)),
    });
  },
);

/**
 * The dashboard's headline view: how the funnel is doing, the latest pass
 * sales, passes about to run out, and whether email and payments are
 * actually live.
 */
aiAdminRouter.get(
  "/overview",
  async (_req, res) => {
    const config = await getAiConfig();
    const now = new Date();
    const weekAgo = new Date(now.getTime() - 7 * DAY_MS);
    const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
    const twoWeeksOut = new Date(now.getTime() + 14 * DAY_MS);
    const paid = { kind: "ai_pass" as const, status: "paid" as const };

    const [
      members,
      newThisWeek,
      activePasses,
      autoRenewing,
      buyers,
      revenue,
      revenueThisMonth,
      recentSales,
      expiring,
    ] = await Promise.all([
      AiMember.countDocuments({}),
      AiMember.countDocuments({ createdAt: { $gte: weekAgo } }),
      AiMember.countDocuments({ passExpiresAt: { $gt: now } }),
      AiMember.countDocuments({ autoRenew: true }),
      Order.distinct("aiMember", paid),
      Order.aggregate<{ total: number; count: number }>([
        { $match: paid },
        { $group: { _id: null, total: { $sum: inr }, count: { $sum: 1 } } },
      ]),
      Order.aggregate<{ total: number }>([
        { $match: { ...paid, paidAt: { $gte: monthStart } } },
        { $group: { _id: null, total: { $sum: inr } } },
      ]),
      Order.find(paid).sort({ paidAt: -1 }).limit(6).lean(),
      AiMember.find({ passExpiresAt: { $gt: now, $lte: twoWeeksOut } }).sort({ passExpiresAt: 1 }).limit(6).lean(),
    ]);

    res.json({
      overview: {
        calculatorEnabled: config.calculatorEnabled,
        members,
        newThisWeek,
        buyers: buyers.length,
        activePasses,
        autoRenewing,
        passesSold: revenue[0]?.count ?? 0,
        revenue: revenue[0]?.total ?? 0,
        revenueThisMonth: revenueThisMonth[0]?.total ?? 0,
        recentSales: recentSales.map((o) => ({
          id: String(o._id),
          name: o.buyerName,
          email: o.buyerEmail,
          amount: o.amount,
          currency: o.currency ?? "INR",
          paidAt: o.paidAt ? new Date(o.paidAt).toISOString() : undefined,
          invoiceNumber: o.invoiceNumber ?? "",
        })),
        expiring: expiring.map((m) => memberView(m, config)),
        providers: { email: activeEmailProvider(), payments: activeProvider() },
      },
    });
  },
);

async function loadMember(id: string) {
  if (!mongoose.isValidObjectId(id)) throw new HttpError(404, "Member not found.");
  const member = await AiMember.findById(id);
  if (!member) throw new HttpError(404, "Member not found.");
  return member;
}

/** Gives one pass length for free — a promotion, a goodwill gesture, a payment sorted out by hand. */
aiAdminRouter.post(
  "/members/:id/grant",
  async (req, res) => {
    const member = await loadMember(String(req.params.id));
    const config = await getAiConfig();
    const now = new Date();
    const from = member.passExpiresAt && member.passExpiresAt > now ? member.passExpiresAt : now;
    member.passExpiresAt = new Date(from.getTime() + config.passDays * DAY_MS);
    await member.save();
    res.json({ member: memberView(member.toObject(), config) });
  },
);

/** Stops future auto-renewal charges. They keep the period already paid for. */
aiAdminRouter.post(
  "/members/:id/stop-renewal",
  async (req, res) => {
    const member = await loadMember(String(req.params.id));
    if (!member.subscriptionId || !member.autoRenew) throw new HttpError(409, "Auto-renewal isn't on for this member.");
    await cancelSubscription(member.subscriptionId, true);
    member.set({ autoRenew: false, nextChargeAt: undefined });
    await member.save();
    res.json({ member: memberView(member.toObject(), await getAiConfig()) });
  },
);

/** Ends their pass and auto-renewal at once. Paid orders stay in Billing. */
aiAdminRouter.post(
  "/members/:id/revoke",
  async (req, res) => {
    const member = await loadMember(String(req.params.id));
    if (member.subscriptionId && member.autoRenew) {
      await cancelSubscription(member.subscriptionId, false);
      member.set({ autoRenew: false, nextChargeAt: undefined, subscriptionStatus: "cancelled" });
    }
    member.set({ passExpiresAt: undefined });
    await member.save();
    res.json({ member: memberView(member.toObject(), await getAiConfig()) });
  },
);

