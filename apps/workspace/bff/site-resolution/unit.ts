const WORDS = 'stiege|stg|top|tür|tuer|whg|wohnung'
const WORD = `(?:${WORDS})(?!\\p{L})\\.?\\s*`
const VALUE = '(?:\\d+[a-z]?|[a-z])(?![\\p{L}\\d])'
const PART = `(?:\\s*/\\s*(?:${WORD})?${VALUE}|\\s+${WORD}${VALUE})`
const BUILDING = '\\d+[a-z]?(?:-\\d+[a-z]?)?'
const IN_LINE = new RegExp(`(?<!(?:gnr|${WORDS})\\.?\\s*)(?<![\\p{L}\\d-])(${BUILDING})(${PART}+)(?=[\\s,]|$)`, 'iu')
const DETACHED = new RegExp(`(?<=\\p{L}\\.?\\s+${BUILDING}(?=[\\s,]).*?),?\\s+((?:${WORD}${VALUE}[\\s/]*)+)(?=,|$)`, 'iu')
const WHOLE = new RegExp(`^${PART}+$`, 'iu')

export const MAX_UNIT_LENGTH = 40

export function normalUnit(raw: string): string {
  const unit = raw.replace(/\s+/g, ' ').replace(/\s*\/\s*/g, '/').trim()
  return unit.startsWith('/') ? unit : ` ${unit}`
}

export function isUnit(text: string): boolean {
  return text.length <= MAX_UNIT_LENGTH && WHOLE.test(normalUnit(text))
}

function detachedUnit(line: string): { line: string; unit: string | null } {
  const match = DETACHED.exec(line)
  const unit = match ? normalUnit(match[1]) : null
  if (!match || !unit || unit.length > MAX_UNIT_LENGTH) return { line, unit: null }
  return { line: `${line.slice(0, match.index)}${line.slice(match.index + match[0].length)}`, unit }
}

export function splitUnit(line: string): { line: string; unit: string | null } {
  const match = IN_LINE.exec(line)
  if (!match) return detachedUnit(line)
  const end = match.index + match[0].length
  const unit = normalUnit(match[2])
  if (unit.length > MAX_UNIT_LENGTH) return { line, unit: null }
  return { line: `${line.slice(0, match.index + match[1].length)}${line.slice(end)}`, unit }
}

export function unitOnRow(rowHouseKey: string, typedHouseKey: string, unit: string | null): string | null {
  return unit && rowHouseKey !== typedHouseKey ? unit : null
}

const HYPHENED = /^(\d+)([a-z]?)-(\d+)([a-z]?)$/i

export function behindHyphen(houseNumber: string): { building: string; unit: string | null } | null {
  const match = HYPHENED.exec(houseNumber)
  if (!match) return null
  const [, from, letter, to, toLetter] = match
  const range = Number(to) > Number(from) && (Number(to) - Number(from)) % 2 === 0
  return { building: `${from}${letter}`, unit: range ? null : `/${to}${toLetter}` }
}
