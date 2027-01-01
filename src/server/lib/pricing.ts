/**
 * What a visitor pays for the pass, in their own currency. India pays the
 * admin's ₹ price. Everyone else pays that × the international multiplier,
 * converted at today's rate and charged in their currency through Razorpay
 * (which needs international payments turned on in the Razorpay account).
 *
 * The country comes from the visitor's connection (Vercel's geo header,
 * forwarded by the website). Unknown means India, so a missing header never
 * charges anyone the international price.
 */
import type { AiConfig } from "./aiAccess";

const EURO = ["AT", "BE", "CY", "DE", "EE", "ES", "FI", "FR", "GR", "HR", "IE", "IT", "LT", "LU", "LV", "MT", "NL", "PT", "SI", "SK"];

/** Countries with their own currency. Any other country outside India pays in US dollars. */
const CURRENCY_BY_COUNTRY: Record<string, string> = {
  ...Object.fromEntries(EURO.map((c) => [c, "EUR"])),
  US: "USD", GB: "GBP", CA: "CAD", AU: "AUD", NZ: "NZD", SG: "SGD", AE: "AED", SA: "SAR", QA: "QAR",
  MY: "MYR", TH: "THB", PH: "PHP", JP: "JPY", HK: "HKD", NP: "NPR", LK: "LKR", BD: "BDT",
  ZA: "ZAR", KE: "KES", CH: "CHF", SE: "SEK", NO: "NOK", DK: "DKK", PL: "PLN", IL: "ILS", MX: "MXN", MU: "MUR",
};

export interface VisitorPrice {
  /** ISO currency code. */
  currency: string;
  /** In that currency's main unit (dollars, not cents). */
  amount: number;
  /** The same amount in rupees, for revenue figures. */
  amountInr: number;
  /** False for India: the ₹ price, auto-renew available. */
  international: boolean;
  /** 1 INR in this currency (1 in India), for showing sample figures in it. */
  rate: number;
}

let rates: { at: number; values: Record<string, number> } | null = null;
const RATES_TTL_MS = 12 * 60 * 60 * 1000;

/** 1 INR in each currency, refreshed twice a day. Null if the rate service is down and nothing is cached. */
async function inrRates(): Promise<Record<string, number> | null> {
  if (rates && Date.now() - rates.at < RATES_TTL_MS) return rates.values;
  try {
    const res = await fetch("https://open.er-api.com/v6/latest/INR", { signal: AbortSignal.timeout(4000) });
    const data = (await res.json()) as { rates?: Record<string, number> };
    if (!data.rates) throw new Error("no rates");
    rates = { at: Date.now(), values: data.rates };
  } catch (error) {
    console.error("[pricing] exchange rates unavailable:", error);
  }
  return rates?.values ?? null;
}

const decimalsOf = (currency: string) =>
  new Intl.NumberFormat("en", { style: "currency", currency }).resolvedOptions().maximumFractionDigits ?? 2;

export function normalizeCountry(raw: unknown): string {
  const code = String(raw ?? "").trim().toUpperCase();
  return /^[A-Z]{2}$/.test(code) ? code : "IN";
}

export async function priceFor(config: AiConfig, country: string): Promise<VisitorPrice> {
  const india: VisitorPrice = { currency: "INR", amount: config.passPrice, amountInr: config.passPrice, international: false, rate: 1 };
  if (country === "IN" || !config.intlPricingEnabled) return india;

  const currency = CURRENCY_BY_COUNTRY[country] ?? "USD";
  const rate = (await inrRates())?.[currency];
  // Without a rate there's no fair foreign price; the ₹ price is the safe fallback.
  if (!rate) return india;

  const amountInr = config.passPrice * config.intlMultiplier;
  const factor = 10 ** decimalsOf(currency);
  // Rounded up to the smallest unit, so it never comes out a fraction of a cent short.
  const amount = Math.ceil(amountInr * rate * factor) / factor;
  return { currency, amount, amountInr, international: true, rate };
}

/** Amount in the smallest unit Razorpay expects (cents, paise; yen as is). */
export const minorUnits = (amount: number, currency: string) => Math.round(amount * 10 ** decimalsOf(currency));
