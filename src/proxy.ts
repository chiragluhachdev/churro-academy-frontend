import NextAuth from "next-auth";
import { NextResponse } from "next/server";

import { authConfig } from "@/auth.config";
import { isMaintenanceOn } from "@/server/lib/maintenance";

/**
 * Cheap gate, run before every request: bounces anonymous visitors away from
 * the admin area, and — when the admin has flipped maintenance mode on —
 * swaps every public page for the "we'll be back soon" one. Wrapped in
 * `auth` so an admin sign-in older than 10 minutes counts as signed out here
 * too (and its cookie is cleared), not just a cookie that happens to exist.
 */

const { auth } = NextAuth(authConfig);

/** Always reachable, maintenance or not — otherwise the admin could never sign back in to turn it off. */
const MAINTENANCE_EXEMPT_PREFIXES = ["/admin", "/login", "/api/auth", "/maintenance"];

export const proxy = auth(async (request) => {
  const { pathname } = request.nextUrl;
  const signedIn = Boolean(request.auth?.user);

  const isAdminRoute = pathname === "/admin" || pathname.startsWith("/admin/");
  if (isAdminRoute && !signedIn) {
    const url = new URL("/login", request.url);
    url.searchParams.set("next", pathname);
    return NextResponse.redirect(url);
  }

  // A signed-in admin always sees the real site, so they can check it over
  // before turning maintenance mode back off.
  const exempt = signedIn || MAINTENANCE_EXEMPT_PREFIXES.some((p) => pathname === p || pathname.startsWith(`${p}/`));
  if (!exempt && (await isMaintenanceOn())) {
    return NextResponse.rewrite(new URL("/maintenance", request.url));
  }

  return NextResponse.next();
});

export const config = {
  // api/webhooks is left out so Razorpay always gets through: maintenance mode
  // would otherwise swallow payment confirmations.
  matcher: ["/((?!_next/static|_next/image|favicon.ico|sitemap.xml|robots.txt|api/webhooks/).*)"],
};
