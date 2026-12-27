export const SEARCH_SYNTAX_PART_KINDS = ['fileType', 'pattern', 'phrase', 'exclude', 'project', 'uploader'] as const
export type SearchSyntaxPartKind = (typeof SEARCH_SYNTAX_PART_KINDS)[number]

export interface SearchSyntaxPart {
  kind: SearchSyntaxPartKind
  token: string
  value: string
}

export interface UploaderReading {
  name: string
  token: string
  rest: string[]
}

export interface UploaderCandidate {
  readings: UploaderReading[]
}

export interface ParsedSearchText {
  words: string[]
  phrases: string[]
  excluded: string[]
  patterns: string[]
  fileTypes: string[]
  excludedFileTypes: string[]
  projectNames: Array<{ token: string; name: string }>
  uploaders: UploaderCandidate[]
  parts: SearchSyntaxPart[]
}

const FILE_TYPE_KEYS = new Set(['typ', 'type', 'dateityp', 'filetype', 'ext', 'endung', 'format'])
const PROJECT_KEYS = new Set(['projekt', 'project'])
const UPLOADER_KEYS = new Set(['von', 'by', 'uploader', 'hochgeladen'])
const UPLOADER_WORDS = new Set(['von', 'by'])

export const KNOWN_FILE_TYPES: ReadonlySet<string> = new Set([
  'pdf', 'dwg', 'dxf', 'ifc', 'rvt', 'pln', 'skp', 'doc', 'docx', 'xls', 'xlsx', 'csv', 'ppt', 'pptx', 'txt', 'md',
  'png', 'jpg', 'jpeg', 'tif', 'tiff', 'heic', 'msg', 'eml', 'zip', 'bcf',
])
const FILE_WORDS = new Set(['datei', 'dateien', 'file', 'files', 'modell', 'modelle', 'model', 'models'])

const EXTENSION = /^[a-z0-9]{1,8}$/
const DOTTED_EXTENSION = /^\*?\.([a-z0-9]{1,8})$/i
const KEYED = /^([a-zäöü]+):(.+)$/i
const TRAILING_PUNCTUATION = /[?!.,;:]+$/

const QUOTES = /[„“”«»]/g

const NAME_STOP_WORDS: ReadonlySet<string> = new Set([
  'der', 'die', 'das', 'den', 'dem', 'des', 'ein', 'eine', 'einen', 'einem', 'einer', 'und', 'oder', 'fuer', 'für', 'mit',
  'im', 'in', 'am', 'an', 'auf', 'zu', 'zum', 'zur', 'vom', 'von', 'bei', 'the', 'and', 'or', 'of', 'for', 'with', 'to', 'a', 'an',
])

interface RawToken {
  text: string
  quoted: boolean
  negated: boolean
  key: string | null
}

function tokenize(text: string): RawToken[] {
  const tokens: RawToken[] = []
  const pattern = /(-?)(?:([a-zäöü]+):)?"([^"]*)"?|(\S+)/gi
  for (const match of text.replace(QUOTES, '"').matchAll(pattern)) {
    if (match[4] !== undefined) {
      tokens.push({ text: match[4], quoted: false, negated: false, key: null })
      continue
    }
    const inner = match[3].trim()
    if (inner === '') continue
    tokens.push({ text: inner, quoted: true, negated: match[1] === '-', key: match[2]?.toLowerCase() ?? null })
  }
  return tokens
}

const isWildcard = (word: string): boolean => word.includes('*') || /\?(?=[\p{L}\p{N}?])/u.test(word)

export function wildcardCore(pattern: string): string {
  return pattern.replace(/[*?]+/g, ' ').trim()
}

export function isNameStopWord(word: string): boolean {
  return NAME_STOP_WORDS.has(word.toLocaleLowerCase())
}

function fileTypeOf(value: string): string | null {
  const lowered = value.toLowerCase().replace(/^\*?\./, '')
  return EXTENSION.test(lowered) ? lowered : null
}

export function parseSearchText(text: string): ParsedSearchText {
  const parsed: ParsedSearchText = {
    words: [],
    phrases: [],
    excluded: [],
    patterns: [],
    fileTypes: [],
    excludedFileTypes: [],
    projectNames: [],
    uploaders: [],
    parts: [],
  }
  const whole = (name: string, token: string): UploaderCandidate => ({ readings: [{ name, token, rest: [] }] })
  const tokens = tokenize(text)
  const addFileType = (token: string, value: string): void => {
    if (!parsed.fileTypes.includes(value)) parsed.fileTypes.push(value)
    parsed.parts.push({ kind: 'fileType', token, value })
  }
  for (let index = 0; index < tokens.length; index++) {
    const token = tokens[index]
    if (token.quoted) {
      const written = `${token.negated ? '-' : ''}${token.key ? `${token.key}:` : ''}"${token.text}"`
      if (token.key && PROJECT_KEYS.has(token.key)) parsed.projectNames.push({ token: written, name: token.text })
      else if (token.key && UPLOADER_KEYS.has(token.key)) parsed.uploaders.push(whole(token.text, written))
      else if (token.negated) {
        parsed.excluded.push(token.text)
        parsed.parts.push({ kind: 'exclude', token: written, value: token.text })
      } else {
        parsed.phrases.push(token.text)
        parsed.parts.push({ kind: 'phrase', token: written, value: token.text })
      }
      continue
    }
    const raw = token.text
    const keyed = KEYED.exec(raw)
    if (keyed && !/^\d/.test(keyed[2])) {
      const key = keyed[1].toLowerCase()
      const value = keyed[2].replace(TRAILING_PUNCTUATION, '')
      const type = FILE_TYPE_KEYS.has(key) ? fileTypeOf(value) : null
      if (type) {
        addFileType(raw, type)
        continue
      }
      if (PROJECT_KEYS.has(key) && value) {
        parsed.projectNames.push({ token: raw, name: value })
        continue
      }
      if (UPLOADER_KEYS.has(key) && value) {
        parsed.uploaders.push(whole(value, raw))
        continue
      }
    }
    const leftOutType = raw.startsWith('-') ? (DOTTED_EXTENSION.exec(raw.slice(1)) ?? /^-(?:typ|type|dateityp|filetype|ext):\*?\.?([a-z0-9]{1,8})$/i.exec(raw)) : null
    if (leftOutType) {
      const value = leftOutType[1].toLowerCase()
      if (!parsed.excludedFileTypes.includes(value)) parsed.excludedFileTypes.push(value)
      parsed.parts.push({ kind: 'exclude', token: raw, value: `.${value}` })
      continue
    }
    const dotted = DOTTED_EXTENSION.exec(raw)
    if (dotted) {
      addFileType(raw, dotted[1].toLowerCase())
      continue
    }
    const fileWords = /^([a-z0-9]{2,5})-(\p{L}+)$/iu.exec(raw)
    if (fileWords && KNOWN_FILE_TYPES.has(fileWords[1].toLowerCase()) && FILE_WORDS.has(fileWords[2].toLowerCase())) {
      addFileType(raw, fileWords[1].toLowerCase())
      continue
    }
    const next = tokens[index + 1]
    if (
      KNOWN_FILE_TYPES.has(raw.toLowerCase()) &&
      next &&
      !next.quoted &&
      FILE_WORDS.has(next.text.replace(TRAILING_PUNCTUATION, '').toLowerCase())
    ) {
      addFileType(`${raw} ${next.text}`, raw.toLowerCase())
      index++
      continue
    }
    if (raw.startsWith('-') && raw.length > 1 && /^-\p{L}/u.test(raw)) {
      const word = raw.slice(1).replace(TRAILING_PUNCTUATION, '')
      parsed.excluded.push(word)
      parsed.parts.push({ kind: 'exclude', token: raw, value: word })
      continue
    }
    if (UPLOADER_WORDS.has(raw.toLowerCase()) && next?.quoted && !next.negated && !next.key) {
      parsed.uploaders.push(whole(next.text, `${raw} "${next.text}"`))
      index += 1
      continue
    }
    if (UPLOADER_WORDS.has(raw.toLowerCase()) && next && !next.quoted && /^\p{L}/u.test(next.text)) {
      const first = next.text.replace(TRAILING_PUNCTUATION, '')
      const second = tokens[index + 2]
      const surname = second && !second.quoted && /^\p{Lu}/u.test(second.text) ? second.text.replace(TRAILING_PUNCTUATION, '') : null
      const firstOnly: UploaderReading = { name: first, token: `${raw} ${next.text}`, rest: surname ? [surname] : [] }
      parsed.uploaders.push({
        readings: surname ? [{ name: `${first} ${surname}`, token: `${raw} ${next.text} ${second.text}`, rest: [] }, firstOnly] : [firstOnly],
      })
      index += surname ? 2 : 1
      continue
    }
    if (isWildcard(raw)) {
      if (wildcardCore(raw) === '') continue
      parsed.patterns.push(raw)
      parsed.parts.push({ kind: 'pattern', token: raw, value: raw })
      continue
    }
    const word = raw.replace(TRAILING_PUNCTUATION, '') || raw
    if (word === '-') continue
    parsed.words.push(word)
  }
  return parsed
}

export interface ResolvedPerson {
  userId: string
  name: string
}

export interface ResolvedProject {
  id: string
  name: string
}

export interface SearchTextIntent {
  plain: string
  query: string
  nameTerms: string[]
  phrases: string[]
  excluded: string[]
  patterns: string[]
}

export interface ResolvedSearchText {
  intent: SearchTextIntent | null
  excluded: string[]
  excludedFileTypes: string[]
  fileTypes: string[]
  projectIds: string[] | null
  uploaderIds: string[] | null
  parts: SearchSyntaxPart[]
  terms: string[]
}

export const foldGerman = (value: string): string =>
  value
    .normalize('NFC')
    .toLocaleLowerCase()
    .replace(/ä/g, 'ae')
    .replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue')
    .replace(/ß/g, 'ss')
    .trim()

function matchPeople(readings: readonly UploaderReading[], people: readonly ResolvedPerson[]): { found: ResolvedPerson[]; reading: UploaderReading | null } {
  for (const reading of readings) {
    const wanted = foldGerman(reading.name)
    if (wanted.length < 2) continue
    const whole = people.filter((person) => foldGerman(person.name) === wanted)
    if (whole.length > 0) return { found: whole, reading }
    if (wanted.includes(' ')) continue
    const byWord = people.filter((person) => foldGerman(person.name).split(/\s+/).some((part) => part === wanted))
    if (byWord.length > 0) return { found: byWord, reading }
  }
  return { found: [], reading: null }
}

function matchProjects(name: string, projects: readonly ResolvedProject[]): ResolvedProject[] {
  const wanted = foldGerman(name)
  const exact = projects.filter((project) => foldGerman(project.name) === wanted)
  return exact.length > 0 ? exact : projects.filter((project) => foldGerman(project.name).includes(wanted))
}

const quoteIfSpaced = (value: string): string => (/\s/.test(value) ? `"${value}"` : value)

export function resolveSearchText(
  parsed: ParsedSearchText,
  directory: { people: readonly ResolvedPerson[]; projects: readonly ResolvedProject[] }
): ResolvedSearchText {
  const words = [...parsed.words]
  const parts = [...parsed.parts]
  let uploaderIds: string[] | null = null
  for (const candidate of parsed.uploaders) {
    const { found, reading } = matchPeople(candidate.readings, directory.people)
    if (!reading) {
      words.push(...candidate.readings[0].name.split(/\s+/))
      continue
    }
    words.push(...reading.rest)
    uploaderIds = [...new Set([...(uploaderIds ?? []), ...found.map((person) => person.userId)])]
    parts.push({ kind: 'uploader', token: reading.token, value: found.map((person) => person.name).join(', ') })
  }
  let projectIds: string[] | null = null
  for (const candidate of parsed.projectNames) {
    const found = matchProjects(candidate.name, directory.projects)
    if (found.length === 0) {
      words.push(...candidate.name.split(/\s+/))
      continue
    }
    projectIds = [...new Set([...(projectIds ?? []), ...found.map((project) => project.id)])]
    parts.push({ kind: 'project', token: candidate.token, value: found.map((project) => project.name).join(', ') })
  }
  const cores = parsed.patterns.map(wildcardCore).filter((core) => core !== '')
  const plainParts = [...words, ...parsed.phrases, ...cores]
  const plain = plainParts.join(' ').trim()
  const intent: SearchTextIntent | null = plain !== ''
    ? {
        plain,
        query: [...words, ...parsed.phrases.map((phrase) => `"${phrase}"`), ...cores, ...parsed.excluded.map((word) => `-${quoteIfSpaced(word)}`)]
          .join(' ')
          .trim(),
        nameTerms: [...words.filter((word) => !isNameStopWord(word)), ...parsed.phrases],
        phrases: parsed.phrases,
        excluded: parsed.excluded,
        patterns: parsed.patterns,
      }
    : null
  return {
    intent,
    excluded: parsed.excluded,
    excludedFileTypes: parsed.excludedFileTypes,
    fileTypes: parsed.fileTypes,
    projectIds,
    uploaderIds,
    parts,
    terms: [...words, ...parsed.phrases, ...cores].filter((term) => term.length > 0 && !isNameStopWord(term)),
  }
}

export function needsDirectory(parsed: ParsedSearchText): boolean {
  return parsed.uploaders.length > 0
}

export function likeFromWildcard(pattern: string): string {
  return pattern
    .replace(/[\\%_]/g, (char) => `\\${char}`)
    .replace(/\*+/g, '%')
    .replace(/\?/g, '_')
}

export function withoutToken(text: string, token: string): string {
  const written = text.replace(QUOTES, '"')
  const standsAlone = (at: number): boolean =>
    (at === 0 || /\s/.test(written[at - 1])) && (at + token.length === written.length || /\s/.test(written[at + token.length]))
  let at = written.indexOf(token)
  while (at !== -1 && !standsAlone(at)) at = written.indexOf(token, at + 1)
  if (at === -1 || token === '') return text
  return `${written.slice(0, at)}${written.slice(at + token.length)}`.replace(/\s{2,}/g, ' ').trim()
}

export function nameKey(value: string): string {
  return foldGerman(value).replace(/[\s_.-]+/g, ' ').trim()
}

export function namePatternLike(pattern: string): string {
  return `%${likeFromWildcard(nameKey(pattern.replace(/[*?]/g, (char) => (char === '*' ? '\u0001' : '\u0002'))))
    .replace(/\u0001/g, '%')
    .replace(/\u0002/g, '_')}%`
}
