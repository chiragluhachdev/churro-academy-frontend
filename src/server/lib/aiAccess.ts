import { AiSettings } from "../models/AiSettings";

export interface AiConfig {
  calculatorEnabled: boolean;
  passName: string;
  /** Whole rupees, GST inclusive: the price in India. */
  passPrice: number;
  passDays: number;
  autoRenewEnabled: boolean;
  /** Outside India: charge in the visitor's currency, at passPrice × intlMultiplier. */
  intlPricingEnabled: boolean;
  intlMultiplier: number;
}

const DEFAULTS: AiConfig = {
  calculatorEnabled: false,
  passName: "Churro AI Pass",
  passPrice: 999,
  passDays: 365,
  autoRenewEnabled: true,
  intlPricingEnabled: true,
  intlMultiplier: 2,
};

export async function getAiConfig(): Promise<AiConfig> {
  const doc = await AiSettings.findOne({ key: "ai" }).lean();
  return {
    calculatorEnabled: doc?.calculatorEnabled ?? DEFAULTS.calculatorEnabled,
    passName: doc?.passName || DEFAULTS.passName,
    passPrice: doc?.passPrice ?? DEFAULTS.passPrice,
    passDays: doc?.passDays ?? DEFAULTS.passDays,
    autoRenewEnabled: doc?.autoRenewEnabled ?? DEFAULTS.autoRenewEnabled,
    intlPricingEnabled: doc?.intlPricingEnabled ?? DEFAULTS.intlPricingEnabled,
    intlMultiplier: doc?.intlMultiplier ?? DEFAULTS.intlMultiplier,
  };
}

/** " Asha@Example.com " → "asha@example.com", or null if it isn't an email address. */
export function normalizeEmail(raw: string): string | null {
  const email = raw.trim().toLowerCase();
  return email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : null;
}

/** There's no free try: a member either holds a pass or needs to buy one. */
export type AiAccess = "pass" | "locked";

interface MemberLike {
  _id: unknown;
  phone?: string | null;
  name?: string | null;
  email?: string | null;
  passExpiresAt?: Date | null;
  subscriptionStatus?: string | null;
  autoRenew?: boolean | null;
  nextChargeAt?: Date | null;
  lastLoginAt?: Date | null;
  createdAt?: Date | null;
}

/** The one place that decides what a member can do right now. */
export function accessFor(member: MemberLike, _config: AiConfig, now = new Date()): AiAccess {
  return member.passExpiresAt && member.passExpiresAt > now ? "pass" : "locked";
}

const iso = (d?: Date | null) => (d ? new Date(d).toISOString() : undefined);

export function memberView(member: MemberLike, config: AiConfig) {
  return {
    id: String(member._id),
    phone: member.phone ?? "",
    name: member.name ?? "",
    email: member.email ?? "",
    access: accessFor(member, config),
    passExpiresAt: iso(member.passExpiresAt),
    autoRenew: Boolean(member.autoRenew),
    subscriptionStatus: member.subscriptionStatus ?? "",
    nextChargeAt: iso(member.nextChargeAt),
    lastLoginAt: iso(member.lastLoginAt),
    joinedAt: iso(member.createdAt),
  };
}
