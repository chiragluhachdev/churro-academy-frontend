import "server-only";

import crypto from "node:crypto";

import { applySubscriptionEvent } from "../lib/aiRenewals";
import { connectDB } from "../lib/db";
import { fulfillPaidOrder } from "../lib/fulfillment";
import { nextInvoiceNumber } from "../lib/invoice";
import type { RazorpaySubscription } from "../lib/subscriptions";
import { Order } from "../models/Order";

interface RazorpayEvent {
  event?: string;
  payload?: {
    payment?: { entity?: { id?: string; order_id?: string; invoice_id?: string | null; amount?: number } };
    subscription?: { entity?: RazorpaySubscription };
  };
}

/** The signature covers the exact bytes Razorpay sent, so this needs the raw body, never re-serialized JSON. */
function signatureMatches(rawBody: Buffer, signature: string, secret: string): boolean {
  const expected = Buffer.from(crypto.createHmac("sha256", secret).update(rawBody).digest("hex"), "utf8");
  const given = Buffer.from(signature, "utf8");
  return expected.length === given.length && crypto.timingSafeEqual(expected, given);
}

/**
 * Safety net for the one gap the client-confirm flow has: if a payment
 * captures on Razorpay's side but the buyer's browser never calls back
 * (closed tab, crash, flaky network) right after paying, the order would
 * otherwise sit "created" forever — paid for, but never marked paid, no
 * invoice, no email. Razorpay calls this once money moves, independent of
 * the browser. Returns the HTTP status to answer with.
 *
 * The payment is recorded before answering, so if the database is briefly
 * unreachable Razorpay sees a 500 and retries instead of the payment being
 * lost. Everything here is safe to run twice. Emails go out after the answer.
 */
export async function handleRazorpayWebhook(rawBody: Buffer, signature: string | null): Promise<number> {
  const secret = process.env.RAZORPAY_WEBHOOK_SECRET;
  if (!secret) {
    console.error("[webhook] RAZORPAY_WEBHOOK_SECRET is not set — rejecting.");
    return 503;
  }
  if (!signature || rawBody.length === 0) return 400;
  if (!signatureMatches(rawBody, signature, secret)) {
    console.warn("[webhook] signature did not match — ignoring.");
    return 400;
  }

  let event: RazorpayEvent;
  try {
    event = JSON.parse(rawBody.toString("utf8"));
  } catch {
    return 400;
  }

  try {
    await connectDB();
    await processEvent(event);
    return 200;
  } catch (error) {
    console.error(`[webhook] ${event.event} failed, Razorpay will retry:`, error);
    return 500;
  }
}

async function processEvent(event: RazorpayEvent): Promise<void> {
  // Churro AI auto-renewal: activation, each charge, failures, cancellation.
  const subscription = event.payload?.subscription?.entity;
  if (event.event?.startsWith("subscription.") && subscription?.id) {
    await applySubscriptionEvent(event.event, subscription, event.payload?.payment?.entity);
    return;
  }

  if (event.event !== "payment.captured") return;
  const payment = event.payload?.payment?.entity;
  // A subscription charge also fires payment.captured; subscription.charged above is what books it.
  if (payment?.invoice_id) return;
  const razorpayOrderId = payment?.order_id;
  const paymentId = payment?.id;
  if (!razorpayOrderId || !paymentId) return;

  const order = await Order.findOne({ providerOrderId: razorpayOrderId });
  if (!order) {
    console.warn(`[webhook] payment.captured for unknown order ${razorpayOrderId}`);
    return;
  }
  if (order.status !== "created") return; // already handled by the client's own confirm — normal, not an error

  // Same atomic claim as POST /orders/:id/confirm: only one path can ever
  // move an order out of "created", so this and a client confirm racing each
  // other can never both succeed.
  const invoiceNumber = await nextInvoiceNumber();
  const claimed = await Order.findOneAndUpdate(
    { _id: order._id, status: "created" },
    { status: "paid", paidAt: new Date(), providerPaymentId: paymentId, invoiceNumber },
    { new: true },
  );
  if (!claimed) return; // lost the race to the client's own confirm

  console.log(`[webhook] order ${String(claimed._id)} marked paid — client never confirmed, webhook caught it`);
  await fulfillPaidOrder(claimed);
}
