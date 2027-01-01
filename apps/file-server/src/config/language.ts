export type Language = 'de' | 'en'

const spoken = (tag: string): Language => (tag.trim().toLowerCase().startsWith('de') ? 'de' : 'en')

/** The first language of a browser's list that this program speaks. */
export function languageOfBrowser(accepted: string | undefined): Language {
  const wanted = (accepted ?? '')
    .split(',')
    .map((entry) => {
      const [tag = '', quality] = entry.split(';q=')
      return { tag: tag.trim().toLowerCase(), quality: quality === undefined ? 1 : Number(quality) }
    })
    .sort((a, b) => b.quality - a.quality)
    .find(({ tag }) => /^(de|en)\b/.test(tag))
  return spoken(wanted?.tag ?? 'en')
}

export function languageOfSystem(env: Record<string, string | undefined> = process.env, locale = Intl.DateTimeFormat().resolvedOptions().locale): Language {
  return spoken(env.LC_ALL || env.LC_MESSAGES || env.LANG || locale)
}
