function required(name: string, value: string | undefined): string {
  if (!value) {
    throw new Error(`Missing environment variable ${name}. See .env.example.`);
  }
  return value;
}

/** Server-only environment values. Never import this from a Client Component. */
export const serverEnv = {
  get siteUrl() {
    return process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000";
  },
  get riderUrl() {
    const configured = process.env.NEXT_PUBLIC_RIDER_URL?.trim();
    if (configured) return configured.replace(/\/$/, "");
    const site = this.siteUrl.replace(/\/$/, "");
    if (/^https?:\/\/(www\.)?shoppinher\.app$/i.test(site)) {
      return site.replace(/\/\/(www\.)?/i, "//rider.");
    }
    return `${site}/rider`;
  },
  get databaseUrl() {
    return required("DATABASE_URL", process.env.DATABASE_URL);
  },
  /** Canonical customer tracker base URL (tracker.shoppinher.app in production). */
  get trackerUrl() {
    const configured = process.env.NEXT_PUBLIC_TRACKER_URL?.trim();
    if (configured) return configured.replace(/\/$/, "");
    const site = this.siteUrl.replace(/\/$/, "");
    if (/^https?:\/\/(www\.)?shoppinher\.app$/i.test(site)) {
      return site.replace(/\/\/(www\.)?/i, "//tracker.");
    }
    return `${site}/t`;
  },
  trackerUrlForToken(token: string) {
    return `${this.trackerUrl.replace(/\/$/, "")}/${token.toUpperCase()}`;
  },
  get filesDir() {
    return process.env.FILES_DIR ?? "/var/lib/shoppinher/files";
  },
  get smtpConfigured() {
    return Boolean(this.smtpHost && this.smtpUser && this.smtpPass);
  },
  get smtpHost() {
    return process.env.SMTP_HOST?.trim() ?? "";
  },
  get smtpPort() {
    const port = Number(process.env.SMTP_PORT ?? "587");
    return Number.isFinite(port) ? port : 587;
  },
  get smtpUser() {
    return process.env.SMTP_USER?.trim() ?? "";
  },
  get smtpPass() {
    return process.env.SMTP_PASS ?? "";
  },
  get smtpFrom() {
    return process.env.SMTP_FROM?.trim() ?? this.smtpUser;
  },
  get cronSecret() {
    return process.env.CRON_SECRET ?? "";
  },
  get otpSecret() {
    return (
      process.env.OTP_SECRET?.trim() ||
      process.env.CRON_SECRET?.trim() ||
      process.env.DATABASE_URL ||
      "shoppinher-dev-otp-secret"
    );
  },
  get turnstileSecretKey() {
    return process.env.TURNSTILE_SECRET_KEY?.trim() ?? "";
  },
  get turnstileSiteKey() {
    return (
      process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY?.trim() ||
      process.env.TURNSTILE_SITE_KEY?.trim() ||
      ""
    );
  },
};
