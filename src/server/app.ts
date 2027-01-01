import "server-only";

import { connectDB } from "./lib/db";
import { HttpError } from "./lib/http";
import { Response, type Request, type Router } from "./router";
import { adminRouter } from "./routes/admin";
import { aiRouter } from "./routes/ai";
import { aiAdminRouter } from "./routes/aiAdmin";
import { authRouter } from "./routes/auth";
import { chatRouter } from "./routes/chat";
import { adminContentRouter, contentRouter } from "./routes/content";
import { coursesRouter } from "./routes/courses";
import { liveSessionsRouter } from "./routes/liveSessions";
import { ordersRouter } from "./routes/orders";
import { uploadRouter } from "./routes/upload";

/** Most specific first: /admin/content has to win over /admin. */
const MOUNTS: [string, Router][] = [
  ["/auth", authRouter],
  ["/chat", chatRouter],
  ["/courses", coursesRouter],
  ["/orders", ordersRouter],
  ["/content", contentRouter],
  ["/admin/content", adminContentRouter],
  ["/admin/live-sessions", liveSessionsRouter],
  ["/admin/ai", aiAdminRouter],
  ["/admin", adminRouter],
  ["/ai", aiRouter],
  ["/upload", uploadRouter],
];

export interface ApiResult {
  status: number;
  /** Plain JSON: dates and Mongo ids are already strings. */
  data: unknown;
}

/** A JSON round trip, exactly what a network hop would do: drops undefined keys, turns dates and ids into strings. */
const toJson = (value: unknown) => (value === undefined ? undefined : JSON.parse(JSON.stringify(value)));

function findRoute(method: string, pathname: string) {
  for (const [prefix, router] of MOUNTS) {
    if (pathname !== prefix && !pathname.startsWith(`${prefix}/`)) continue;
    const found = router.match(method, pathname.slice(prefix.length).split("/").filter(Boolean));
    if (found) return found;
  }
  return null;
}

/** Runs one API call. Expected failures come back as a status with `{ error }`, never as a throw. */
export async function handleApi(
  method: string,
  path: string,
  options: { body?: unknown; token?: string } = {},
): Promise<ApiResult> {
  try {
    const url = new URL(path, "http://internal");
    const route = findRoute(method, url.pathname);
    if (!route) return { status: 404, data: { error: "Not found." } };

    const req: Request = {
      params: route.params,
      query: Object.fromEntries(url.searchParams),
      body: toJson(options.body),
      token: options.token,
    };
    const res = new Response();

    await connectDB();
    for (const handler of route.handlers) {
      await handler(req, res);
      if (res.sent) break;
    }
    return { status: res.statusCode, data: toJson(res.body) };
  } catch (error) {
    if (error instanceof HttpError) return { status: error.status, data: { error: error.message } };
    // Duplicate key from a unique index — surface it as a conflict, not a 500.
    if (typeof error === "object" && error && (error as { code?: number }).code === 11000) {
      return { status: 409, data: { error: "That already exists." } };
    }
    console.error(`[api] ${method} ${path.split("?")[0]} failed:`, error);
    return { status: 500, data: { error: "Something went wrong." } };
  }
}
