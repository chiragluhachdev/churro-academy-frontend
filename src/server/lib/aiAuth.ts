import jwt from "jsonwebtoken";

import { env } from "./env";
import { HttpError } from "./http";
import type { Request } from "../router";

/**
 * Churro AI members get their own token, separate from the admin's: a
 * different audience, so neither kind of token is ever accepted where the
 * other is expected.
 */
const AUDIENCE = "churroai";

interface MemberPayload {
  sub: string;
}

export function signMemberToken(memberId: string): string {
  return jwt.sign({ sub: memberId } satisfies MemberPayload, env.jwtSecret, {
    audience: AUDIENCE,
    expiresIn: "30d",
  });
}

export function requireMember(req: Request) {
  if (!req.token) throw new HttpError(401, "Please sign in to Churro AI.");
  try {
    const payload = jwt.verify(req.token, env.jwtSecret, { audience: AUDIENCE }) as unknown as MemberPayload;
    req.memberId = payload.sub;
  } catch {
    throw new HttpError(401, "Your session has ended. Please sign in again.");
  }
}
