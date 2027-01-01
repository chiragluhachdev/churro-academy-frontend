import { connectDB } from "./db";
import { SiteSettings } from "../models/SiteSettings";

const TTL_MS = 20_000;
const TIMEOUT_MS = 2500;

let cached: { at: number; on: boolean } | null = null;

async function readFlag(): Promise<boolean> {
  await connectDB();
  const doc = await SiteSettings.findOne({ key: "site" }).select("maintenanceEnabled").lean();
  return doc?.maintenanceEnabled ?? false;
}

/** For the proxy, which asks on almost every request — so the answer is kept for 20 seconds. */
export async function isMaintenanceOn(): Promise<boolean> {
  if (cached && Date.now() - cached.at < TTL_MS) return cached.on;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error("timed out")), TIMEOUT_MS);
    });
    const on = await Promise.race([readFlag(), timeout]);
    cached = { at: Date.now(), on };
    return on;
  } catch (error) {
    // A slow or unreachable database must never lock real visitors out of the site.
    console.error("[maintenance] couldn't read the flag:", error);
    return cached?.on ?? false;
  } finally {
    clearTimeout(timer);
  }
}
