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
  get filesDir() {
    return process.env.FILES_DIR ?? "/var/lib/shoppinher/files";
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
    return process.env.SMTP_FROM?.trim() ?? "";
  },
};
