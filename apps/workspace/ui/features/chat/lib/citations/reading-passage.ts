const READ_LINE = /^Gelesen:\s*(.+?)\s*\([a-z_]+,\s*[a-z]+\)$/
const SUMMARY_LINE = /^Summary:\s*(.+)$/

const says = (summary: string, value: string): boolean =>
  new RegExp(`(?<!\\d)(?<!\\d[.,])${value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![.,]?\\d)`).test(summary)

export const readingInWords = (passage: string | undefined): string | undefined => {
  const lines = (passage ?? '').split('\n').map((line) => line.trim()).filter(Boolean)
  if (lines.length === 0) return undefined
  const values: string[] = []
  let summary = ''
  for (const line of lines) {
    const read = READ_LINE.exec(line)
    const said = read ? null : SUMMARY_LINE.exec(line)
    if (read) values.push(read[1]!)
    else if (said) summary = said[1]!
    else return undefined
  }
  const unsaid = values.filter((value) => !says(summary, value))
  return [summary, unsaid.join('; ')].filter(Boolean).join('\n') || undefined
}
