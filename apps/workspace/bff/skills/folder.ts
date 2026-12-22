import { createHash } from 'node:crypto'
import { zipSync, type Zippable } from 'fflate'
import { parse as parseYaml, stringify as stringifyYaml } from 'yaml'
import { UnprocessableError } from '@/lib/api/errors'
import { unzipNamed, type ZipMember } from '@/features/documents/lib/unzip-named'
import { countryHits } from './country-check'
import {
  MAX_SKILL_BODY_LENGTH,
  MAX_SKILL_DESCRIPTION_LENGTH,
  MAX_SKILL_FILE_BYTES,
  MAX_SKILL_FILES,
  MAX_SKILL_FOLDER_BYTES,
  MAX_SKILL_NAME_LENGTH,
  NAME_PATTERN,
  XML_TAG_PATTERN,
  skillMetadataSchema,
} from './types'

export { MAX_SKILL_FILE_BYTES, MAX_SKILL_FILES, MAX_SKILL_FOLDER_BYTES }

export const SKILL_MD = 'SKILL.md'
export const MAX_SKILL_COMPATIBILITY_LENGTH = 500

const FRONTMATTER_KEYS = ['name', 'description', 'license', 'compatibility', 'metadata', 'allowed-tools'] as const
const TOP_LEVEL_DIRECTORIES = ['scripts', 'references', 'assets'] as const
const TOP_LEVEL_FILE_PREFIXES = ['LICENSE', 'NOTICE'] as const
const CODE_EXTENSIONS = ['.js', '.mjs', '.cjs', '.ts', '.mts', '.cts', '.tsx', '.jsx'] as const
const ZIP_JUNK = /(^|\/)(__MACOSX\/|\.DS_Store$)/

export type SkillHolderKind = 'platform' | 'organization' | 'project' | 'user'

export type SkillFolderFile = { path: string; bytes: Uint8Array }

export type SkillFolder = { name: string; files: readonly SkillFolderFile[] }

export type SkillFolderProblem = { path: string; message: string; tokens?: string[] }

export type SkillFrontmatter = {
  name: string
  description: string
  license?: string
  compatibility?: string
  metadata: Record<string, string>
  allowedTools?: string
}

export type StoredSkillFile = { path: string; bytes: Uint8Array; size: number; sha256: string; isText: boolean }

export type ValidSkillFolder = SkillFrontmatter & {
  body: string
  files: StoredSkillFile[]
  revision: string
}

export class SkillFolderInvalidError extends UnprocessableError {
  constructor(readonly problems: SkillFolderProblem[]) {
    super(
      `The skill folder is not valid: ${problems.map(({ path, message }) => (path ? `${path}: ${message}` : message)).join('; ')}`,
      { problems },
    )
  }
}

const utf8 = new TextEncoder()

export function textFile(path: string, text: string): SkillFolderFile {
  return { path, bytes: utf8.encode(text) }
}

export function sha256Hex(bytes: Uint8Array | string): string {
  return createHash('sha256').update(bytes).digest('hex')
}

export function decodeText(bytes: Uint8Array): string | null {
  try {
    const text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes)
    return text.includes('\0') ? null : text
  } catch {
    return null
  }
}

function byUtf8(left: string, right: string): number {
  return Buffer.compare(Buffer.from(left, 'utf8'), Buffer.from(right, 'utf8'))
}

export function folderRevision(files: readonly { path: string; sha256: string }[]): string {
  const lines = [...files].sort((left, right) => byUtf8(left.path, right.path)).map(({ path, sha256 }) => `${path}:${sha256}`)
  return sha256Hex(lines.join('\n'))
}

const FRONTMATTER = /^---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n([\s\S]*))?$/

function stringValue(value: unknown): string | null {
  if (typeof value === 'string') return value
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  return null
}

export function parseSkillMd(text: string): { frontmatter: SkillFrontmatter; body: string } | { problems: string[] } {
  const match = FRONTMATTER.exec(text.replace(/^\uFEFF/, ''))
  if (!match) return { problems: ['SKILL.md must open with a YAML frontmatter block between two `---` lines.'] }
  let raw: unknown
  try {
    raw = parseYaml(match[1]!, { uniqueKeys: true })
  } catch (error) {
    return { problems: [`The frontmatter is not valid YAML: ${error instanceof Error ? error.message.split('\n')[0] : 'unreadable'}`] }
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { problems: ['The frontmatter must be a YAML mapping.'] }
  const fields = raw as Record<string, unknown>
  const problems: string[] = []
  const unknownKeys = Object.keys(fields).filter((key) => !(FRONTMATTER_KEYS as readonly string[]).includes(key))
  if (unknownKeys.length > 0) {
    problems.push(`Unknown frontmatter key(s): ${unknownKeys.join(', ')}. Allowed: ${FRONTMATTER_KEYS.join(', ')}.`)
  }

  const name = typeof fields.name === 'string' ? fields.name.trim() : ''
  if (!name) problems.push('`name` is required.')
  else if (name.length > MAX_SKILL_NAME_LENGTH) problems.push(`\`name\` is at most ${MAX_SKILL_NAME_LENGTH} characters.`)
  else if (!NAME_PATTERN.test(name)) problems.push('`name` is lowercase a-z/0-9 separated by single hyphens.')

  const description = typeof fields.description === 'string' ? fields.description.trim() : ''
  if (!description) problems.push('`description` is required.')
  else if (description.length > MAX_SKILL_DESCRIPTION_LENGTH)
    problems.push(`\`description\` is at most ${MAX_SKILL_DESCRIPTION_LENGTH} characters.`)
  else if (XML_TAG_PATTERN.test(description)) problems.push('`description` must not contain XML tags.')

  const frontmatter: SkillFrontmatter = { name, description, metadata: {} }

  if (fields.license !== undefined) {
    const license = stringValue(fields.license)?.trim()
    if (!license) problems.push('`license` is a non-empty string.')
    else frontmatter.license = license
  }
  if (fields.compatibility !== undefined) {
    const compatibility = stringValue(fields.compatibility)?.trim()
    if (!compatibility) problems.push('`compatibility` is a non-empty string.')
    else if (compatibility.length > MAX_SKILL_COMPATIBILITY_LENGTH)
      problems.push(`\`compatibility\` is at most ${MAX_SKILL_COMPATIBILITY_LENGTH} characters.`)
    else frontmatter.compatibility = compatibility
  }
  if (fields.metadata !== undefined && fields.metadata !== null) {
    if (typeof fields.metadata !== 'object' || Array.isArray(fields.metadata)) {
      problems.push('`metadata` is a mapping of string keys to string values.')
    } else {
      const metadata: Record<string, string> = {}
      for (const [key, value] of Object.entries(fields.metadata as Record<string, unknown>)) {
        const text = stringValue(value)
        if (text === null) problems.push(`\`metadata.${key}\` must be a string.`)
        else metadata[key] = text
      }
      const checked = skillMetadataSchema.safeParse(metadata)
      if (!checked.success) problems.push(...checked.error.issues.map((issue) => `\`metadata\`: ${issue.message}`))
      frontmatter.metadata = metadata
    }
  }
  if (fields['allowed-tools'] !== undefined) {
    const tools = fields['allowed-tools']
    const listed = Array.isArray(tools) ? tools.map(stringValue) : [stringValue(tools)]
    if (listed.some((tool) => tool === null)) problems.push('`allowed-tools` is a string or a list of strings.')
    else frontmatter.allowedTools = (listed as string[]).join(' ').trim()
  }

  const body = (match[2] ?? '').replace(/^(?:[ \t]*\r?\n)+/, '').trimEnd()
  if (!body) problems.push('SKILL.md needs a body below the frontmatter.')
  else if (body.length > MAX_SKILL_BODY_LENGTH) problems.push(`The SKILL.md body is at most ${MAX_SKILL_BODY_LENGTH} characters.`)

  return problems.length > 0 ? { problems } : { frontmatter, body }
}

export type SkillMdFields = { name: string; description: string } & Record<string, unknown>

export function skillMdFields(frontmatter: SkillFrontmatter): SkillMdFields {
  const fields: SkillMdFields = { name: frontmatter.name, description: frontmatter.description }
  if (frontmatter.license) fields.license = frontmatter.license
  if (frontmatter.compatibility) fields.compatibility = frontmatter.compatibility
  if (Object.keys(frontmatter.metadata).length > 0) fields.metadata = { ...frontmatter.metadata }
  if (frontmatter.allowedTools) fields['allowed-tools'] = frontmatter.allowedTools
  return fields
}

export function serialiseSkillMd(frontmatter: SkillFrontmatter, body: string): string {
  return `---\n${stringifyYaml(skillMdFields(frontmatter), { lineWidth: 0 })}---\n\n${body.trim()}\n`
}

function pathProblem(path: string): string | null {
  if (path.length === 0) return 'A file needs a path.'
  if (path.includes('\0')) return 'A path must not contain NUL.'
  if (path.includes('\\')) return 'A path uses forward slashes only.'
  if (path.startsWith('/')) return 'A path is relative to the skill folder.'
  if (path.normalize('NFC') !== path) return 'A path must be in Unicode NFC.'
  const segments = path.split('/')
  if (segments.some((segment) => segment === '')) return 'A path has no empty segment.'
  if (segments.some((segment) => segment === '..' || segment === '.')) return 'A path must not contain `.` or `..`.'
  return null
}

function layoutProblem(path: string): string | null {
  const segments = path.split('/')
  const top = segments[0]!
  if (segments.length === 1) {
    if (top === SKILL_MD || TOP_LEVEL_FILE_PREFIXES.some((prefix) => top.startsWith(prefix))) return null
    return `Only ${SKILL_MD}, LICENSE*, NOTICE* and the folders ${TOP_LEVEL_DIRECTORIES.join('/, ')}/ sit at the top of a skill.`
  }
  if (!(TOP_LEVEL_DIRECTORIES as readonly string[]).includes(top)) {
    return `Only the folders ${TOP_LEVEL_DIRECTORIES.join('/, ')}/ sit at the top of a skill.`
  }
  if (top === 'references' && segments.length > 2) return 'references/ is one level deep.'
  return null
}

function isCode(path: string): boolean {
  const lowered = path.toLowerCase()
  return path.split('/')[0] === 'scripts' || CODE_EXTENSIONS.some((extension) => lowered.endsWith(extension))
}

function linkTargets(markdown: string): Set<string> {
  const raw = [
    ...[...markdown.matchAll(/\]\(\s*<?([^)\s>]+)/g)].map((match) => match[1]!),
    ...[...markdown.matchAll(/^ {0,3}\[[^\]]+\]:\s*<?([^\s>]+)/gm)].map((match) => match[1]!),
  ]
  const targets = new Set<string>()
  for (const target of raw) {
    let clean = target.replace(/[#?].*$/, '')
    try {
      clean = decodeURI(clean)
    } catch {
      // the link stays as written
    }
    targets.add(clean.replace(/^(\.\/)+/, ''))
  }
  return targets
}

function countryProblem(path: string, text: string): SkillFolderProblem | null {
  const tokens = [...new Set([...countryHits(path.split('/').join(' ')), ...countryHits(text)].map((hit) => hit.text))]
  if (tokens.length === 0) return null
  return { path, message: `names a country (${tokens.join(', ')}); a platform skill serves every office`, tokens }
}

export function validateSkillFolder(folder: SkillFolder, options: { holder: SkillHolderKind }): ValidSkillFolder {
  const problems: SkillFolderProblem[] = []
  const platform = options.holder === 'platform'
  if (folder.files.length > MAX_SKILL_FILES) problems.push({ path: '', message: `A skill holds at most ${MAX_SKILL_FILES} files.` })

  const seen = new Map<string, string>()
  const stored: StoredSkillFile[] = []
  const texts = new Map<string, string>()
  let total = 0
  for (const { path, bytes } of folder.files) {
    const wrongPath = pathProblem(path)
    if (wrongPath) {
      problems.push({ path, message: wrongPath })
      continue
    }
    const folded = path.toLowerCase()
    const twin = seen.get(folded)
    if (twin !== undefined) {
      problems.push({ path, message: twin === path ? 'The path appears twice.' : `Differs from ${twin} only in case.` })
      continue
    }
    seen.set(folded, path)
    const wrongPlace = layoutProblem(path)
    if (wrongPlace) problems.push({ path, message: wrongPlace })
    total += bytes.byteLength
    if (bytes.byteLength > MAX_SKILL_FILE_BYTES) problems.push({ path, message: `A file is at most ${MAX_SKILL_FILE_BYTES / 1024} KiB.` })
    const text = decodeText(bytes)
    if (!platform && isCode(path)) problems.push({ path, message: 'Only a platform skill carries scripts.' })
    if (!platform && text === null) problems.push({ path, message: 'An office, person or project skill holds text files only.' })
    if (text !== null) texts.set(path, text)
    stored.push({ path, bytes, size: bytes.byteLength, sha256: sha256Hex(bytes), isText: text !== null })
  }
  if (total > MAX_SKILL_FOLDER_BYTES) {
    problems.push({ path: '', message: `A skill is at most ${MAX_SKILL_FOLDER_BYTES / 1024 / 1024} MiB.` })
  }

  const skillMd = texts.get(SKILL_MD)
  let parsed: { frontmatter: SkillFrontmatter; body: string } | null = null
  if (!seen.has(SKILL_MD.toLowerCase()) || seen.get(SKILL_MD.toLowerCase()) !== SKILL_MD) {
    problems.push({ path: SKILL_MD, message: `A skill folder needs ${SKILL_MD}.` })
  } else if (skillMd === undefined) {
    problems.push({ path: SKILL_MD, message: `${SKILL_MD} must be UTF-8 text.` })
  } else {
    const result = parseSkillMd(skillMd)
    if ('problems' in result) problems.push(...result.problems.map((message) => ({ path: SKILL_MD, message })))
    else parsed = result
  }
  if (parsed && parsed.frontmatter.name !== folder.name) {
    problems.push({ path: SKILL_MD, message: `\`name\` (${parsed.frontmatter.name}) must equal the folder name (${folder.name}).` })
  }

  if (skillMd !== undefined) {
    const linked = linkTargets(skillMd)
    for (const { path } of stored) {
      if (!path.startsWith('references/')) continue
      if (linked.has(path) || linked.has(`/skills/${folder.name}/${path}`)) continue
      problems.push({ path, message: `Link it from ${SKILL_MD} (\`${path}\` or \`/skills/${folder.name}/${path}\`).` })
    }
  }

  if (platform) {
    for (const [path, text] of texts) {
      const found = countryProblem(path, text)
      if (found) problems.push(found)
    }
    for (const { path, isText } of stored) {
      if (isText) continue
      const found = countryProblem(path, '')
      if (found) problems.push(found)
    }
  }

  if (problems.length > 0 || !parsed) throw new SkillFolderInvalidError(problems)
  const files = [...stored].sort((left, right) => byUtf8(left.path, right.path))
  return { ...parsed.frontmatter, body: parsed.body, files, revision: folderRevision(files) }
}

function invalidZip(message: string): SkillFolderInvalidError {
  return new SkillFolderInvalidError([{ path: '', message }])
}

export function folderFromZip(zip: Uint8Array, options: { name?: string } = {}): SkillFolder {
  let declared = 0
  let entries = 0
  let tooLarge = false
  let unzipped: ZipMember[]
  try {
    unzipped = unzipNamed(zip, (file) => {
      if (file.name.endsWith('/') || ZIP_JUNK.test(file.name)) return false
      entries += 1
      declared += file.originalSize
      if (entries > MAX_SKILL_FILES || declared > MAX_SKILL_FOLDER_BYTES) tooLarge = true
      return !tooLarge
    })
  } catch (error) {
    throw invalidZip(`The zip cannot be read: ${error instanceof Error ? error.message : 'unreadable'}.`)
  }
  if (tooLarge) {
    throw invalidZip(`A skill is at most ${MAX_SKILL_FILES} files and ${MAX_SKILL_FOLDER_BYTES / 1024 / 1024} MiB unpacked.`)
  }
  const files = unzipped.map(({ name: path, bytes }) => ({ path, bytes }))
  if (files.length === 0) throw invalidZip('The zip holds no files.')

  const tops = new Set(files.map(({ path }) => path.split('/')[0]!))
  const nested = files.every(({ path }) => path.includes('/'))
  if (nested && tops.size === 1) {
    const [name] = tops
    return { name: name!, files: files.map(({ path, bytes }) => ({ path: path.slice(name!.length + 1), bytes })) }
  }
  const skillMd = files.find(({ path }) => path === SKILL_MD)
  if (!skillMd) throw invalidZip(`The zip holds neither one top-level folder nor ${SKILL_MD} at its root.`)
  const parsed = parseSkillMd(decodeText(skillMd.bytes) ?? '')
  const name = options.name ?? ('frontmatter' in parsed ? parsed.frontmatter.name : '')
  return { name, files }
}

const ZIP_MTIME = new Date('2026-01-01T00:00:00Z')

export function folderToZip(folder: SkillFolder): Uint8Array {
  const entries: Zippable = {}
  for (const { path, bytes } of folder.files) entries[`${folder.name}/${path}`] = [bytes, { mtime: ZIP_MTIME }]
  return zipSync(entries, { level: 6 })
}
