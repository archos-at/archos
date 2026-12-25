/**
 * @param {string | undefined} host the request's Host header
 * @param {string | undefined} siteUrl the address the site's canonical URLs name
 */
export function isCopyOfSite(host, siteUrl) {
  if (!host || !siteUrl || !URL.canParse(siteUrl)) return false
  return host.toLowerCase().split(':', 1)[0].endsWith(`.${new URL(siteUrl).hostname}`)
}

/**
 * The Markdown twin of a page: for assistants, never a search result of its own.
 * @param {string} pathname
 */
export const isMarkdownTwin = (pathname) => pathname.endsWith('.md')
