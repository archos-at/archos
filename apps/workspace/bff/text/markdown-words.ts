import { stripDirectives } from './answer-directives'
import { closesCodeFence, openingCodeFence, type CodeFence } from './code-fence'
import { isDelimiterRow } from './markdown-table'

export const withoutMarks = (markdown: string): string =>
  markdown
    .replace(/^#{1,6}[ \t]+/gm, '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/(\*\*|__)(.+?)\1/g, '$2')
    .replace(/(?<![\w*])\*(?!\s)(.+?)(?<!\s)\*(?![\w*])/g, '$1')
    .replace(/`([^`]+)`/g, '$1')

const BEFORE_THE_WORDS = /^[ \t]*(?:>[ \t]?)*(?:#{1,6}[ \t]+|[-*+][ \t]+(?:\[[ xX]\][ \t]+)?)?/
const CLOSING_HASHES = /[ \t]+#+[ \t]*$/
const LINK = /!?\[((?:\\.|[^\]\\])*)\]\((?:[^()]|\([^()]*\))*\)/g
const LINK_CUT_SHORT = /!?\[([^\]]*)\]\([^)]*$/
const ADDRESS_LINK = /<((?:https?:\/\/|mailto:)[^<>\s]+)>/g
const LINE_BREAK = /[ \t]*<br[ \t]*\/?>[ \t]*/gi
const UNDERSCORED = /(?<![\w_])_(?![\s_])(.+?)(?<![\s_])_(?![\w_])/g
const STRUCK = /~~(.+?)~~/g
const UNPAIRED = /\*\*|~~/g
const ESCAPED = /\\([!-/:-@[-`{-~])/g

const cellsOf = (row: string): string =>
  row
    .replace(/^\||\|$/g, '')
    .split(/(?<!\\)\|/)
    .map((cell) => cell.trim())
    .filter(Boolean)
    .join(' · ')

const lineInWords = (line: string): string => {
  const words = line.replace(BEFORE_THE_WORDS, '').replace(CLOSING_HASHES, '').trimEnd()
  const row = words.startsWith('|') ? cellsOf(words) : words
  const linked = row.replace(LINK, '$1').replace(LINK_CUT_SHORT, '$1').replace(ADDRESS_LINK, '$1').replace(LINE_BREAK, ' ')
  return withoutMarks(linked).replace(UNDERSCORED, '$1').replace(STRUCK, '$1').replace(UNPAIRED, '').replace(ESCAPED, '$1')
}

export function markdownInWords(markdown: string): string {
  const lines: string[] = []
  let fence: CodeFence | null = null
  for (const line of stripDirectives(markdown).split('\n')) {
    if (fence) {
      if (closesCodeFence(line, fence)) fence = null
      else lines.push(line)
      continue
    }
    fence = openingCodeFence(line)
    if (fence || isDelimiterRow(line)) continue
    lines.push(lineInWords(line))
  }
  return lines.join('\n').replace(/\n{3,}/g, '\n\n').trim()
}
