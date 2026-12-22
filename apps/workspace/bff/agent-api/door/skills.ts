import type { McpServer } from '@modelcontextprotocol/server'
import { type Skill, type SkillReadResult, type SkillSource, SkillsExtension } from '@modelcontextprotocol/server/ext/skills'
import { isSkillsEnabled } from '@/lib/authz/feature-flags'
import { SKILL_MD, skillMdFields } from '@/lib/skills/folder'
import { SKILL_SEARCH_MAX } from '@/lib/skills/types'
import { readOperationBody } from '../discovery'
import { findVisibleOperation } from '../policy'
import type { McpCallContext } from '../telemetry'
import { PERSON_SURFACE } from './cache-hints'
import { offersDoorGuide } from './index'
import { throwIfBroken } from './read-failure'

export const SKILL_URI_ROOT = 'skill://'
export const PROJECT_SKILL_URI_TEMPLATE = `${SKILL_URI_ROOT}projects/{projectId}/{name}/${SKILL_MD}`

const PROJECTS = 'projects'

export type SkillAddress = { projectId?: string; name: string; path: string }

type SkillFile = { path: string; size: number; sha256: string }

type SkillAnswer = { name: string; description: string; metadata?: Record<string, string>; files?: SkillFile[] }

type FileAnswer = SkillFile & { skill: string } & ({ text: string } | { base64: string })

const encodePath = (path: string) => path.split('/').map(encodeURIComponent).join('/')

export function skillRootUri(name: string, projectId?: string): string {
  const holder = projectId ? `${PROJECTS}/${encodeURIComponent(projectId)}/` : ''
  return `${SKILL_URI_ROOT}${holder}${encodeURIComponent(name)}/`
}

export function skillAddressOf(uri: string): SkillAddress | null {
  if (!uri.startsWith(SKILL_URI_ROOT)) return null
  let segments: string[]
  try {
    segments = uri.slice(SKILL_URI_ROOT.length).split('/').map(decodeURIComponent)
  } catch {
    return null
  }
  if (segments.some((segment) => segment === '' || segment === '.' || segment === '..')) return null
  if (segments[0] === PROJECTS && segments.length >= 4) {
    const [, projectId, name, ...rest] = segments
    return { projectId, name, path: rest.join('/') }
  }
  const [name, ...rest] = segments
  return rest.length > 0 ? { name, path: rest.join('/') } : null
}

export function skillEntryOf(skill: SkillAnswer, projectId?: string): Skill | undefined {
  if (!skill.files) return undefined
  const root = skillRootUri(skill.name, projectId)
  return {
    uri: `${root}${SKILL_MD}`,
    frontmatter: skillMdFields({ name: skill.name, description: skill.description, metadata: skill.metadata ?? {} }),
    resources: skill.files.map((file) => ({ uri: `${root}${encodePath(file.path)}`, digest: `sha256:${file.sha256}`, size: file.size })),
  }
}

const MIME_TYPES: Readonly<Record<string, string>> = {
  md: 'text/markdown',
  txt: 'text/plain',
  json: 'application/json',
  js: 'text/javascript',
  mjs: 'text/javascript',
  cjs: 'text/javascript',
  ts: 'text/typescript',
  mts: 'text/typescript',
  py: 'text/x-python',
  html: 'text/html',
  css: 'text/css',
  csv: 'text/csv',
  xml: 'application/xml',
  svg: 'image/svg+xml',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
}

function mimeTypeOf(path: string, text: boolean): string {
  const extension = path.includes('.') ? path.slice(path.lastIndexOf('.') + 1).toLowerCase() : ''
  return MIME_TYPES[extension] ?? (text ? 'text/plain' : 'application/octet-stream')
}

function skillReadInput(address: SkillAddress, file?: string) {
  const query = { ...(address.projectId ? { projectId: address.projectId } : {}), ...(file ? { file } : {}) }
  return { view: 'one', params: { name: address.name }, query }
}

function sourceFor(ctx: McpCallContext): SkillSource {
  return {
    async list() {
      const read = await readOperationBody(ctx, 'skill-get', { view: 'search', query: { limit: SKILL_SEARCH_MAX } })
      throwIfBroken(SKILL_URI_ROOT, read)
      if ('refusal' in read) return { skills: [] }
      const hits = (read.body as { skills?: SkillAnswer[] } | null)?.skills ?? []
      return { skills: hits.flatMap((hit) => skillEntryOf(hit) ?? []) }
    },
    async get(uri) {
      const address = skillAddressOf(uri)
      if (!address || address.path !== SKILL_MD) return undefined
      const read = await readOperationBody(ctx, 'skill-get', skillReadInput(address))
      throwIfBroken(uri, read)
      const skill = 'refusal' in read ? undefined : (read.body as { skill?: SkillAnswer } | null)?.skill
      return skill?.name === address.name ? skillEntryOf(skill, address.projectId) : undefined
    },
    async read(uri): Promise<SkillReadResult | undefined> {
      const address = skillAddressOf(uri)
      if (!address) return undefined
      const read = await readOperationBody(ctx, 'skill-get', skillReadInput(address, address.path))
      throwIfBroken(uri, read)
      const file = 'refusal' in read ? undefined : (read.body as { file?: FileAnswer } | null)?.file
      if (!file || file.skill !== address.name) return undefined
      if ('text' in file) return { text: file.text, mimeType: mimeTypeOf(file.path, true) }
      return { bytes: new Uint8Array(Buffer.from(file.base64, 'base64')), mimeType: mimeTypeOf(file.path, false) }
    },
  }
}

export function offersNativeSkills(ctx: McpCallContext): boolean {
  return (
    offersDoorGuide(ctx) &&
    findVisibleOperation(ctx.principal, 'skill-get') !== undefined &&
    isSkillsEnabled(ctx.principal.session)
  )
}

export function registerSkills(server: McpServer, ctx: McpCallContext): void {
  if (!offersNativeSkills(ctx)) return
  new SkillsExtension({ source: sourceFor(ctx), cacheHint: PERSON_SURFACE }).attach(server)
}
