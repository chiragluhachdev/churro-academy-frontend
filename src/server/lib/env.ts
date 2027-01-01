function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing required env var: ${name}`);
  return value;
}

/** Read when used, not when imported, so a missing value fails the call that needs it and names itself in the log. */
export const env = {
  get mongoUri() {
    return required("MONGODB_URI");
  },
  get jwtSecret() {
    return required("JWT_SECRET");
  },
  /** Where links in outbound emails point back to. */
  get appUrl() {
    if (process.env.APP_URL) return process.env.APP_URL;
    // Set by Vercel: the project's production domain.
    const domain = process.env.VERCEL_PROJECT_PRODUCTION_URL;
    return domain ? `https://${domain}` : "http://localhost:3000";
  },
};
