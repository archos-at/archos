export interface CorpusFileCandidate {
  fileName: string
  state: string
  displayTitle?: string | null
}

const YEAR_RE = /^(1[89]|20)\d\d$/

interface Terms {
  words: Set<string>
  numbers: Set<string>
  year: string | null
}

function terms(text: string): Terms {
  const tokens = text
    .normalize('NFC')
    .toLowerCase()
    .split(/[^\p{L}\p{N}.]+/u)
    .map((t) => t.replace(/^\.+|\.+$/g, ''))
    .filter(Boolean)
  const years = tokens.filter((t) => YEAR_RE.test(t))
  return {
    words: new Set(tokens.filter((t) => !/\d/.test(t))),
    numbers: new Set(tokens.filter((t) => /\d/.test(t) && !YEAR_RE.test(t))),
    year: years[0] ?? null,
  }
}

const sameSet = (a: Set<string>, b: Set<string>): boolean => a.size === b.size && [...a].every((x) => b.has(x))
const missing = (from: Set<string>, in_: Set<string>): number => [...from].filter((x) => !in_.has(x)).length
const shared = (a: Set<string>, b: Set<string>): number => [...a].filter((x) => b.has(x)).length

interface Titled {
  fileName: string
  work: Terms
  year: string | null
}

function titled(file: CorpusFileCandidate): Titled | null {
  const title = file.displayTitle?.trim()
  if (!title || file.state === 'removed') return null
  const [work, ...edition] = title.split(',')
  return { fileName: file.fileName, work: terms(work), year: terms(edition.join(',')).year }
}

export function resolveCorpusFileName(label: string, files: CorpusFileCandidate[], edition?: string | null): string | null {
  const asked = terms(label)
  if (asked.words.size === 0) return null
  const year = asked.year ?? terms(edition ?? '').year

  const ranked = files
    .map(titled)
    .filter((f): f is Titled => f !== null && sameSet(f.work.numbers, asked.numbers) && shared(f.work.words, asked.words) > 0)
    .map((f) => ({
      f,
      distance: missing(f.work.words, asked.words) + missing(asked.words, f.work.words),
      edition: year !== null && f.year === year ? 0 : 1,
      age: -Number(f.year ?? 0),
    }))
    .sort((a, b) => a.distance - b.distance || a.edition - b.edition || a.age - b.age)
  return ranked[0]?.f.fileName ?? null
}
