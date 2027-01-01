import type { NextAuthConfig } from "next-auth";

/** The signed-in admin, as the login route returns them. */
export interface LoginUser {
  id: string;
  name: string;
  email: string;
  username: string;
  role: "student" | "admin";
  avatar?: string;
}

declare module "next-auth" {
  interface Session {
    user: {
      id: string;
      name: string;
      email: string;
      username: string;
      role: "student" | "admin";
      image?: string | null;
    };
    /** API token, passed on every api() call made on this user's behalf. */
    accessToken: string;
    /** Epoch ms when this sign-in stops working, however active the admin is. */
    endsAt: number;
  }
}

/** Admin sign-ins last 10 minutes from the moment of login — activity doesn't extend them. */
export const ADMIN_SESSION_MS = 10 * 60 * 1000;

/**
 * Everything about the session except how to sign in. Kept apart from auth.ts
 * so the proxy, which runs on every request, can read the session without
 * loading the whole API behind the login check.
 */
export const authConfig = {
  session: { strategy: "jwt", maxAge: ADMIN_SESSION_MS / 1000 },
  pages: { signIn: "/login" },
  providers: [],
  callbacks: {
    async jwt({ token, user, trigger, session }) {
      if (user) {
        const u = user as unknown as LoginUser & { accessToken: string };
        token.id = u.id;
        token.username = u.username;
        token.role = u.role;
        token.accessToken = u.accessToken;
        token.loginAt = Date.now();
      }
      // Returning null ends the session. Tokens from before this limit have no
      // loginAt, so they're ended too.
      const loginAt = typeof token.loginAt === "number" ? token.loginAt : 0;
      if (Date.now() - loginAt >= ADMIN_SESSION_MS) return null;
      // The profile page renames the account and hands back a fresh API
      // token, since the username is baked into it.
      if (trigger === "update" && session?.user) {
        token.name = session.user.name ?? token.name;
        token.username = session.user.username ?? token.username;
        if (session.accessToken) token.accessToken = session.accessToken;
      }
      return token;
    },
    async session({ session, token }) {
      session.user.id = token.id as string;
      session.user.username = token.username as string;
      session.user.role = token.role as "student" | "admin";
      session.accessToken = token.accessToken as string;
      session.endsAt = (token.loginAt as number) + ADMIN_SESSION_MS;
      return session;
    },
  },
} satisfies NextAuthConfig;
