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

/** Of the files beside one, the same sheet with the highest later index, and saved later: „105_B“ beside „105_A“. */
export function nextIndexAmong<One extends { path: string; modified: Date }>(name: string, since: Date, beside: readonly One[], nameOf: (path: string) => string): One | null {
  const own = read(name)
  const later = beside.flatMap((file) => {
    const other = read(nameOf(file.path))
    return other.sheet === own.sheet && other.index > own.index && file.modified > since ? [{ file, index: other.index }] : []
  })
  return later.toSorted((one, other) => other.index - one.index || other.file.modified.getTime() - one.file.modified.getTime())[0]?.file ?? null
}
