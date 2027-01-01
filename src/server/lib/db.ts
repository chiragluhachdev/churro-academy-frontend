import mongoose from "mongoose";

import { env } from "./env";

// On globalThis, so dev hot reloads and separately bundled routes share one connection.
const store = globalThis as typeof globalThis & { __churroDb?: Promise<unknown> };

/**
 * Mongoose checks every collection and index each time it connects. On Vercel
 * that would be on every cold start, with a visitor waiting, so it's left to
 * local runs and the scripts: after changing an index in a model, run
 * `npm run migrate` against the live database.
 */
const manageIndexes = !process.env.VERCEL;

/**
 * Connects once per running instance and reuses it. Call before every query —
 * it's free once connected. The pool is small because Vercel can run many
 * instances at once, and they all share the database's connection limit.
 */
export async function connectDB(): Promise<void> {
  if (mongoose.connection.readyState === mongoose.ConnectionStates.connected) return;
  store.__churroDb ??= mongoose
    .set("strictQuery", true)
    .connect(env.mongoUri, {
      maxPoolSize: 10,
      serverSelectionTimeoutMS: 8000,
      autoIndex: manageIndexes,
      autoCreate: manageIndexes,
    })
    .catch((error) => {
      // Let the next request try again rather than replaying this failure forever.
      store.__churroDb = undefined;
      throw error;
    });
  await store.__churroDb;
}
