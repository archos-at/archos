import type { HelpLink } from './help'

export interface HelpEntry extends HelpLink {
  when: readonly string[]
}

const folded = (text: string): string =>
  text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .replaceAll('ß', 'ss')
    .toLowerCase()

/** The pages that mention every word of the query, those that carry one in their title first. */
export function findHelp<Entry extends HelpEntry>(entries: readonly Entry[], query: string): Entry[] {
  const words = folded(query).split(/\s+/).filter(Boolean)
  if (words.length === 0) return []
  return entries
    .map((entry) => ({ entry, title: folded(entry.title), all: folded([entry.title, entry.summary, ...entry.when].join(' ')) }))
    .filter(({ all }) => words.every((word) => all.includes(word)))
    .map(({ entry, title }) => ({ entry, inTitle: words.filter((word) => title.includes(word)).length }))
    .sort((a, b) => b.inTitle - a.inTitle)
    .map(({ entry }) => entry)
}
