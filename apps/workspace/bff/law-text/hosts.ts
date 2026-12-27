export const LAW_TEXT_HOSTS: ReadonlySet<string> = new Set(['www.ris.bka.gv.at', 'ris.bka.gv.at', 'data.bka.gv.at'])

export const isLawTextUrl = (url: string | undefined | null): boolean => {
  if (!url) return false
  try {
    const parsed = new URL(url)
    return parsed.protocol === 'https:' && LAW_TEXT_HOSTS.has(parsed.hostname.toLowerCase())
  } catch {
    return false
  }
}
