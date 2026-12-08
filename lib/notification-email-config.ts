export function notificationEmailConfig() {
  const { RESEND_API_KEY: apiKey, CLASS_NOTIFICATIONS_FROM: from, CLASS_NOTIFICATIONS_SITE_URL: site } = process.env;
  if (!apiKey || !from || !site) return null;
  try {
    const siteUrl = new URL(site);
    if (siteUrl.protocol !== 'https:' || siteUrl.username || siteUrl.password) return null;
    return { apiKey, from, siteUrl };
  } catch {
    return null;
  }
}
