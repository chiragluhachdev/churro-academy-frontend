import { formatPrice } from "@/lib/format";

/** Churro AI types and pure helpers — safe in client components (no server-only imports). */

/** What a visitor pays: ₹ in India; abroad, their own currency at the international price. */
export interface VisitorPrice {
  currency: string;
  /** In the currency's main unit (dollars, not cents). */
  amount: number;
  international: boolean;
  /** 1 INR in this currency (1 in India), for showing sample figures in it. */
  rate: number;
}

/** "$12.40" / "₹1,240": money in the visitor's own currency. */
export function formatMoney(amount: number, currency: string, wholeUnits = false): string {
  if (currency === "INR" && wholeUnits) return formatPrice(Math.round(amount));
  return new Intl.NumberFormat(currency === "INR" ? "en-IN" : "en", {
    style: "currency",
    currency,
    ...(wholeUnits && { maximumFractionDigits: 0 }),
  }).format(amount);
}

/** Public settings, priced for this visitor. */
export interface AiConfig {
  calculatorEnabled: boolean;
  passName: string;
  passDays: number;
  /** Offer "renews automatically" (Razorpay Subscriptions) at checkout. Always off abroad. */
  autoRenewEnabled: boolean;
  price: VisitorPrice;
}

/** What Admin → Churro AI edits. `passPrice` is the Indian price in whole rupees. */
export interface AiAdminSettings {
  calculatorEnabled: boolean;
  passName: string;
  passPrice: number;
  passDays: number;
  autoRenewEnabled: boolean;
  /** Abroad: charge in the visitor's currency at passPrice × intlMultiplier. */
  intlPricingEnabled: boolean;
  intlMultiplier: number;
}

/**
 * The pass price in the visitor's own currency only — "₹299" in India,
 * "$7.14" in the US. Never both: nobody sees a price meant for elsewhere.
 */
export function formatPassPrice(price: VisitorPrice): string {
  if (price.currency === "INR") return formatPrice(price.amount);
  return new Intl.NumberFormat("en", { style: "currency", currency: price.currency }).format(price.amount);
}

/** There's no free try: a member either holds a pass or needs to buy one. */
export type AiAccess = "pass" | "locked";

export interface AiMember {
  id: string;
  /** The sign-in identity. */
  email: string;
  /** Only on early members, who signed in by phone before email sign-in. */
  phone: string;
  name: string;
  access: AiAccess;
  passExpiresAt?: string;
  /** Auto-renewal is on: Razorpay will charge again at `nextChargeAt`. */
  autoRenew: boolean;
  /** Razorpay's status for their subscription, or "" if they never had one. */
  subscriptionStatus: string;
  nextChargeAt?: string;
  lastLoginAt?: string;
  joinedAt?: string;
}

/** A pass purchase in progress, as the paywall needs it. */
export interface AiPassOrder {
  id: string;
  status: string;
  provider: "dummy" | "razorpay";
  testMode: boolean;
  amount: number;
  currency: string;
  passName: string;
  passDays: number;
  gst: { gstAmount: number; taxableValue: number; gstRate: number };
  /** Razorpay's own order id and publishable key — empty in test mode. */
  providerOrderId: string;
  razorpayKeyId: string;
  buyer: { name: string; email: string; phone: string };
  seller: { companyName: string };
}

export const AI_DEFAULT_CONFIG: AiConfig = {
  calculatorEnabled: false,
  passName: "Churro AI Pass",
  passDays: 365,
  autoRenewEnabled: true,
  price: { currency: "INR", amount: 999, international: false, rate: 1 },
};

/** An auto-renewing pass checkout in progress, as the paywall needs it. */
export interface AiSubscriptionCheckout {
  id: string;
  testMode: boolean;
  razorpayKeyId: string;
  amount: number;
  passName: string;
  passDays: number;
  buyer: { name: string; email: string };
}

/** 365 → "year", 730 → "2 years", 30 → "30 days" — reads as "₹999 / year". */
export function passLength(days: number): string {
  if (days % 365 === 0) return days === 365 ? "year" : `${days / 365} years`;
  return `${days} days`;
}

/** "9876543210" → "+91 98765 43210". */
export function formatPhone(phone: string): string {
  return phone.length === 10 ? `+91 ${phone.slice(0, 5)} ${phone.slice(5)}` : phone;
}

