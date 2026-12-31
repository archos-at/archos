import { markdownInWords } from '@/lib/text/markdown-words'

const HEADING = /^\s*#{1,6}\s/
const RESULT_LINE_LENGTH = 200

/** The first thing a report says, for the line that announces it. */
export function resultLineOf(report: string | null | undefined): string | null {
  if (!report) return null
  const said = report.split('\n').filter((line) => !HEADING.test(line)).join('\n')
  const line = markdownInWords(said).split('\n').find((words) => words.trim().length > 0)?.trim()
  return line ? (line.length > RESULT_LINE_LENGTH ? `${line.slice(0, RESULT_LINE_LENGTH - 1)}…` : line) : null
}
