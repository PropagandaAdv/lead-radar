const BOT_RE = /(bot|crawl|spider|slurp|facebookexternalhit|embedly|preview|monitor|uptime|pingdom|headless|lighthouse|gtmetrix|curl\/|wget\/|python-requests|go-http-client|okhttp|axios|node-fetch|java\/|scrapy|httpclient|semrush|ahrefs|mj12|dotbot|petalbot|bytespider|gptbot|claudebot|perplexity)/i;

export function isBotUserAgent(ua: string | null | undefined): boolean {
  if (!ua) return true; // nessun UA: non è un browser
  return BOT_RE.test(ua);
}
