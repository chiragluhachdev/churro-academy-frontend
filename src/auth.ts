import NextAuth from "next-auth";
import Credentials from "next-auth/providers/credentials";

import { authConfig, type LoginUser } from "@/auth.config";
import { ApiError, api } from "@/lib/api";

/**
 * Credentials are checked by the /auth/login route in src/server. Its token
 * rides along inside the NextAuth session token so server components can call
 * api() as the signed-in admin.
 */
export const { handlers, auth, signIn, signOut } = NextAuth({
  ...authConfig,
  providers: [
    Credentials({
      credentials: {
        email: { label: "Email", type: "email" },
        password: { label: "Password", type: "password" },
      },
      async authorize(credentials) {
        try {
          const { user, token } = await api<{ user: LoginUser; token: string }>(
            "/auth/login",
            {
              method: "POST",
              body: {
                email: String(credentials?.email ?? ""),
                password: String(credentials?.password ?? ""),
              },
            },
          );
          return {
            id: user.id,
            name: user.name,
            email: user.email,
            username: user.username,
            role: user.role,
            image: user.avatar || null,
            accessToken: token,
          };
        } catch (error) {
          if (error instanceof ApiError) return null;
          throw error;
        }
      },
    }),
  ],
});
