import jwt from "jsonwebtoken";

import { env } from "../lib/env";
import { HttpError } from "../lib/http";
import type { Request } from "../router";

export interface AuthPayload {
  sub: string;
  username: string;
  role: "student" | "admin";
}

/** Matches the site: an admin sign-in lasts 10 minutes from login, then must be repeated. */
const ADMIN_TOKEN_TTL = "10m";

export function signToken(payload: AuthPayload): string {
  return jwt.sign(payload, env.jwtSecret, {
    expiresIn: ADMIN_TOKEN_TTL,
  } as jwt.SignOptions);
}

/** Checks the bearer token and attaches its payload. */
export function authenticate(req: Request) {
  if (!req.token) return;
  try {
    req.user = jwt.verify(req.token, env.jwtSecret) as unknown as AuthPayload;
  } catch {
    // An invalid or expired token is treated as anonymous; routes that need
    // a user will reject below with a clear 401.
  }
}

export function requireAdmin(req: Request) {
  if (!req.user) throw new HttpError(401, "Sign in to continue.");
  if (req.user.role !== "admin") throw new HttpError(403, "Admins only.");
}
