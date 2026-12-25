import { plainTextOf, parseMarkdown } from '../../pages/lib/page-syntax'
import { nameKey } from './exported-name'

const FIRST_HEADING = /^\s*#(?:[ \t]+([^\n]*))?(?:\n|$)/

const plain = (line: string): string => plainTextOf(parseMarkdown(line)).replace(/\s+/g, ' ').trim()

const names = (heading: string, filename: string): boolean => {
  const [long, short] = [nameKey(heading), nameKey(filename)]
  return short === '' || long.startsWith(short)
}

/** The title a page carries in its first heading, which a file name only holds shortened and cleaned. */
export function titledText(source: string, filename: string): { title: string; text: string } {
  const text = source.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')
  const match = FIRST_HEADING.exec(text)
  const heading = match ? plain(match[1] ?? '') : ''
  if (!match || (heading !== '' && !names(heading, filename))) return { title: filename, text }
  return { title: heading || filename, text: text.slice(match[0].length) }
}
