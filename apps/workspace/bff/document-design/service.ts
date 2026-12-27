import 'server-only'
import { ownWords } from './own-look'
import { createHash } from 'node:crypto'
import { NotFoundError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import { authorize } from '@/lib/authz/decide'
import { contentDisposition } from '@/lib/documents/content-disposition'
import { FONTS_DIR, type LocalisedDesignSystem } from './folder'
import { INLINE_TEXT_MAX_BYTES, type DesignSystemResolveQuery } from './design-system-wire'
import { takenFiles } from './import/service'
import { findDesignSystem, resolveLocalisedDesignSystem } from './resolve'

const DESIGN_FILE = 'design.json'
const README_FILE = 'README.md'
const BUILD_DIR = 'build/'

const MEDIA_TYPES: Readonly<Record<string, string>> = {
  json: 'application/json',
  md: 'text/markdown',
  txt: 'text/plain',
  css: 'text/css',
  typ: 'text/plain',
  xml: 'application/xml',
  svg: 'image/svg+xml',
  ttf: 'font/ttf',
  otf: 'font/otf',
  dotx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.template',
  potx: 'application/vnd.openxmlformats-officedocument.presentationml.template',
  xltx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.template',
}

export interface DesignSystemSummary {
  readonly id: string
  readonly name: string
  readonly scope: string
  readonly revision: string
  readonly locale: string
}

export interface DesignSystemFileEntry {
  readonly path: string
  readonly bytes: number
  readonly sha256: string
  readonly mediaType: string
  readonly text?: string
}

export interface DesignSystemLook {
  readonly design: unknown
  /** The office's own words. */
  readonly readme: string
  /** What a file is made by: the design language's choices, the office's words, and what always holds. */
  readonly rules: string | null
}

export interface ResolvedDesignSystem extends DesignSystemSummary, DesignSystemLook {
  readonly projectId: string | null
}

export interface DesignSystemDetail extends DesignSystemSummary, DesignSystemLook {
  readonly manifest: LocalisedDesignSystem['manifest']
  readonly files: DesignSystemFileEntry[]
}

function mediaTypeOf(path: string): string {
  return MEDIA_TYPES[path.slice(path.lastIndexOf('.') + 1).toLowerCase()] ?? 'application/octet-stream'
}

function isInlineText(path: string, bytes: Uint8Array, mediaType: string): boolean {
  const textual = mediaType.startsWith('text/') || mediaType.endsWith('json') || mediaType.endsWith('xml')
  return path.startsWith(BUILD_DIR) && textual && bytes.byteLength <= INLINE_TEXT_MAX_BYTES
}

function utf8(bytes: Uint8Array | undefined): string | null {
  return bytes ? Buffer.from(bytes).toString('utf8') : null
}

function summaryOf(system: LocalisedDesignSystem): DesignSystemSummary {
  const { id, name, scope, revision, locale } = system
  return { id, name, scope, revision, locale }
}

async function lookOf(system: LocalisedDesignSystem): Promise<DesignSystemLook> {
  const design = utf8(system.files.get(DESIGN_FILE))
  const rules = utf8(system.files.get(README_FILE))
  return {
    design: design === null ? null : (JSON.parse(design) as unknown),
    readme: await ownWords(system.words ?? ''),
    rules,
  }
}

async function detailOf(system: LocalisedDesignSystem): Promise<DesignSystemDetail> {
  const files = [...system.files].map(([path, bytes]): DesignSystemFileEntry => {
    const mediaType = mediaTypeOf(path)
    const entry = { path, bytes: bytes.byteLength, sha256: createHash('sha256').update(bytes).digest('hex'), mediaType }
    return isInlineText(path, bytes, mediaType) ? { ...entry, text: Buffer.from(bytes).toString('utf8') } : entry
  })
  return {
    ...summaryOf(system),
    ...(await lookOf(system)),
    manifest: system.manifest,
    files,
  }
}

export async function resolveProjectDesignSystem(
  session: AuthorizedSession,
  query: DesignSystemResolveQuery,
): Promise<{ designSystem: ResolvedDesignSystem }> {
  const projectId = query.projectId ?? null
  if (projectId) await authorize(session, 'project:view', { type: 'project', id: projectId })
  const system = await resolveLocalisedDesignSystem({ organizationId: session.organizationId, projectId })
  return { designSystem: { ...summaryOf(system), projectId, ...(await lookOf(system)) } }
}

export async function readableDesignSystem(session: AuthorizedSession, id: string): Promise<LocalisedDesignSystem> {
  const system = await findDesignSystem(session.organizationId, id)
  if (!system) throw new NotFoundError('No design system of this office has this id. design-system-get `view: resolved` names the one in use.')
  if (system.projectId) await authorize(session, 'project:view', { type: 'project', id: system.projectId })
  return system
}

export async function getDesignSystem(session: AuthorizedSession, id: string): Promise<{ designSystem: DesignSystemDetail }> {
  return { designSystem: await detailOf(await readableDesignSystem(session, id)) }
}

export async function designSystemFile(session: AuthorizedSession, id: string, path: string, documentId?: string): Promise<Response> {
  const system = await readableDesignSystem(session, id)
  const bytes = (documentId ? await takenFiles(session, [{ documentId, path }]) : system.files).get(path)
  if (!bytes) {
    throw new NotFoundError(
      path.startsWith(FONTS_DIR)
        ? 'This design system serves no such face: a font is served only where its licence lets a file embed it.'
        : 'This design system has no file at that path; design-system-get `view: one` without `path` lists them.',
    )
  }
  return new Response(Buffer.from(bytes), {
    headers: {
      'Content-Type': 'application/octet-stream',
      'Content-Length': String(bytes.byteLength),
      'Content-Disposition': contentDisposition('attachment', path.slice(path.lastIndexOf('/') + 1)),
      ...(documentId ? { 'Cache-Control': 'private, max-age=300' } : { ETag: `"${system.revision}"` }),
    },
  })
}
