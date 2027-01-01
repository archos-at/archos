import { folded } from './mount'

const INDEX_WORD = /^(?:index|idx|ind|rev|revision|version|v|fassung|stand)$/
const GLUED = /^(index|idx|ind|rev|v)(\d{1,3}|[a-z])$/
const LETTER = /^[a-z]$/
const NUMBER = /^\d{1,3}$/
const ENDS_IN_DIGIT = /\d$/
const EXTENSION = /\.[^.]{1,8}$/
const BETWEEN_WORDS = /[\s_.\-–·()[\]]+/

interface Read {
  /** The name without its index: the same for every state of one sheet. */
  sheet: string
  /** -1 for a sheet that carries none yet, as its first state often does. */
  index: number
}

const valueOf = (written: string): number => (NUMBER.test(written) ? Number(written) : written.charCodeAt(0) - 'a'.charCodeAt(0) + 1)

function read(name: string): Read {
  const [extension = ''] = EXTENSION.exec(name) ?? []
  const words = folded(name.slice(0, name.length - extension.length)).split(BETWEEN_WORDS).filter(Boolean)
  for (const [at, word] of words.entries()) {
    if (at === 0) continue
    const before = words[at - 1]
    const glued = GLUED.exec(word)
    const marked = INDEX_WORD.test(before) && (LETTER.test(word) || NUMBER.test(word))
    if (!glued && !marked && !(LETTER.test(word) && ENDS_IN_DIGIT.test(before))) continue
    const rest = [...words.slice(0, marked ? at - 1 : at), ...words.slice(at + 1)]
    return { sheet: `${rest.join(' ')}${folded(extension)}`, index: valueOf(glued ? glued[2] : word) }
  }
  return { sheet: `${words.join(' ')}${folded(extension)}`, index: -1 }
}

export interface SamePlan {
  own: number
  other: number
  isSameSheet: boolean
}

export function samePlan(name: string, other: string): SamePlan | null {
  const [one, two] = [read(name), read(other)]
  if (one.index < 0 || two.index < 0) return null
  const [short, long] = [one.sheet, two.sheet].toSorted((a, b) => a.length - b.length)
  const isSame = short === long || (short.includes(' ') && long.endsWith(` ${short}`))
  return isSame ? { own: one.index, other: two.index, isSameSheet: short === long } : null
}

export function mayBeNextStateInProject(name: string, other: string, projectName: string): boolean {
  const [own, next] = [read(name), read(other)]
  if (own.index >= 0 || next.index < 2 || EXTENSION.exec(own.sheet)?.[0] !== EXTENSION.exec(next.sheet)?.[0]) return false
  const [words, longer, ofProject] = [own.sheet, next.sheet, folded(projectName)].map((text) => text.replace(EXTENSION, '').split(BETWEEN_WORDS).filter(Boolean))
  return words.length > 0 && words.every((word) => longer.includes(word)) && longer.every((word) => words.includes(word) || ofProject.includes(word))
}

const LEAST_WORDS = 2

export function mayBeCopyOf(name: string, other: string): boolean {
  const [one, two] = [read(name), read(other)]
  if (one.sheet === two.sheet) return one.index === two.index
  if (one.index !== two.index || EXTENSION.exec(one.sheet)?.[0] !== EXTENSION.exec(two.sheet)?.[0]) return false
  const [short, long] = [sheetWordsOf(name), sheetWordsOf(other)].toSorted((a, b) => a.length - b.length)
  if (one.index < 0 || short.length < LEAST_WORDS) return false
  return short.every((word, at) => word === long[at]) || short.every((word, at) => word === long[long.length - short.length + at])
}

export const sheetWordsOf = (name: string): string[] => read(name).sheet.replace(EXTENSION, '').split(' ').filter(Boolean)

export const lastWordOf = (name: string): string => sheetWordsOf(name).at(-1) ?? ''

/** Of the files beside one, the same sheet with the highest later index, and saved later: „105_B“ beside „105_A“. */
export function nextIndexAmong<One extends { path: string; modified: Date }>(name: string, since: Date, beside: readonly One[], nameOf: (path: string) => string): One | null {
  const own = read(name)
  const later = beside.flatMap((file) => {
    const other = read(nameOf(file.path))
    return other.sheet === own.sheet && other.index > own.index && file.modified > since ? [{ file, index: other.index }] : []
  })
  return later.toSorted((one, other) => other.index - one.index || other.file.modified.getTime() - one.file.modified.getTime())[0]?.file ?? null
}
