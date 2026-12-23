import { fuzzyScore } from '@ui-sdk/core/text-match'
import { isPageIcon } from '@/lib/pages/page-icon'

export interface OfferedIcon {
  readonly icon: string
  readonly words: string
}

export function offeredIcons(listed: string): OfferedIcon[] {
  return listed.split('|').map((entry) => {
    const [icon = '', ...words] = entry.trim().split(' ')
    return { icon, words: words.join(' ') }
  })
}

const wordScore = (word: string, query: string): number => (word.startsWith(query) ? 1 + query.length / word.length : fuzzyScore(word, query) / 2)
const scoreOf = ({ words }: OfferedIcon, query: string): number => Math.max(...words.toLowerCase().split(' ').map((word) => wordScore(word, query)))

/** The icons a search means, best first; an emoji typed or pasted is itself the answer. */
export function iconsFor(query: string, offered: readonly OfferedIcon[]): OfferedIcon[] {
  const asked = query.trim().toLowerCase()
  if (asked === '') return [...offered]
  if (isPageIcon(asked)) return [{ icon: asked, words: asked }]
  return offered
    .map((one) => ({ one, score: scoreOf(one, asked) }))
    .filter(({ score }) => score > 0.3)
    .sort((a, b) => b.score - a.score)
    .map(({ one }) => one)
}
