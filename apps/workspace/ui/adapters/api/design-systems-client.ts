import type { DesignPreviewFormat } from '@/shared/design-systems/preview'
import { ApiRequestError } from './api-error'

export const PLATFORM_DEFAULT_ID = 'platform-default'

export interface ColorSlot {
  value: string
  usage: string
}

export interface FaceLicence {
  name: string
  text: string | null
  embed: boolean
}

export interface FaceSlot {
  family: string
  files: Record<string, string>
  weight: number
  officeFallback: string
  licence: FaceLicence
  usage: string
}

export interface DesignJson {
  schema: number
  name: string
  color: Record<string, ColorSlot | ColorSlot[]>
  type: Record<string, unknown>
  page: unknown
  assets: Record<string, string | null>
  templates: Record<string, string | null>
  [key: string]: unknown
}

export interface ManifestFont {
  readonly file: string
  readonly family?: string
  readonly weight?: number
  readonly style?: string
  readonly licence?: string
  readonly embed?: boolean
}

export interface DesignSystemFile {
  readonly path: string
  readonly bytes: number
  readonly mediaType: string
}

export interface DesignSystemDetail {
  readonly id: string
  readonly name: string
  readonly scope: string
  readonly revision: string
  readonly design: DesignJson
  readonly readme: string
  readonly manifest: { readonly fonts: ManifestFont[] }
  readonly files: DesignSystemFile[]
}

export interface SavedDesignSystem {
  readonly id: string
  readonly name: string
  readonly scope: string
  readonly projectId: string | null
  readonly revision: string
  readonly unusedFiles: string[]
}

/** The compiler refused the system: `problems` name the slot first, as `color.text …` or `assets.logo …`. */
export class DesignSystemRefusedError extends Error {
  constructor(readonly problems: string[]) {
    super('The compiler refuses this design system.')
    this.name = 'DesignSystemRefusedError'
  }
}

const ENDPOINT = '/api/design-systems'

const jsonHeaders: HeadersInit = { 'Content-Type': 'application/json' }

async function answered<T>(response: Response, what: string): Promise<T> {
  if (response.ok) return (await response.json()) as T
  if (response.status === 422) {
    const body = (await response.json().catch(() => null)) as {
      details?: { problems?: unknown }
    } | null
    const problems = body?.details?.problems
    if (Array.isArray(problems)) throw new DesignSystemRefusedError(problems.map(String))
  }
  throw new ApiRequestError(`Failed to ${what}: ${response.status}`, response.status)
}

const systemUrl = (id: string): string => `${ENDPOINT}/${encodeURIComponent(id)}`

const fileUrl = (id: string, path: string): string =>
  `${systemUrl(id)}/files/${path.split('/').map(encodeURIComponent).join('/')}`

export const designSystemFileUrl = (id: string, path: string, documentId?: string): string =>
  `${systemUrl(id)}?path=${encodeURIComponent(path)}${documentId ? `&documentId=${encodeURIComponent(documentId)}` : ''}`

export interface ResolvedDesignSystem {
  readonly id: string
  readonly name: string
  readonly scope: string
  readonly revision: string
  readonly projectId: string | null
}

/** The system the office's files (no `projectId`) or one project's files get, and from which scope. */
export async function resolveDesignSystem(projectId?: string): Promise<ResolvedDesignSystem> {
  const query = projectId ? `?projectId=${encodeURIComponent(projectId)}` : ''
  const body = await answered<{ designSystem: ResolvedDesignSystem }>(
    await fetch(`${ENDPOINT}/resolved${query}`),
    'resolve the design system'
  )
  return body.designSystem
}

export async function getDesignSystem(id: string): Promise<DesignSystemDetail> {
  const body = await answered<{ designSystem: DesignSystemDetail }>(
    await fetch(systemUrl(id)),
    'load the design system'
  )
  return body.designSystem
}

export async function createDesignSystem(input: {
  projectId?: string
  name?: string
  from?: string
}): Promise<SavedDesignSystem> {
  const response = await fetch(ENDPOINT, {
    method: 'POST',
    headers: jsonHeaders,
    body: JSON.stringify(input),
  })
  return (await answered<{ designSystem: SavedDesignSystem }>(response, 'create the design system'))
    .designSystem
}

export async function updateDesignSystem(
  id: string,
  input: { design: DesignJson; readme: string; revision: string }
): Promise<SavedDesignSystem> {
  const response = await fetch(systemUrl(id), {
    method: 'PATCH',
    headers: jsonHeaders,
    body: JSON.stringify(input),
  })
  return (await answered<{ designSystem: SavedDesignSystem }>(response, 'save the design system'))
    .designSystem
}

export async function putDesignSystemFile(
  id: string,
  path: string,
  file: Blob
): Promise<SavedDesignSystem> {
  const response = await fetch(fileUrl(id, path), {
    method: 'PUT',
    headers: { 'Content-Type': 'application/octet-stream' },
    body: file,
  })
  return (await answered<{ designSystem: SavedDesignSystem }>(response, 'store the file'))
    .designSystem
}

export async function deleteDesignSystemFile(id: string, path: string): Promise<SavedDesignSystem> {
  const response = await fetch(fileUrl(id, path), { method: 'DELETE' })
  return (await answered<{ designSystem: SavedDesignSystem }>(response, 'remove the file'))
    .designSystem
}

export interface DesignSample {
  readonly format: DesignPreviewFormat
  readonly name: string
  readonly file: Blob
}

const sampleName = (disposition: string | null, format: DesignPreviewFormat): string =>
  /filename="([^"]+)"/.exec(disposition ?? '')?.[1] ?? `sample.${format}`

/** One sample file of the saved system in `format`, made by that format's own skill. */
export async function previewDesignSystem(
  id: string,
  format: DesignPreviewFormat
): Promise<DesignSample> {
  const response = await fetch(`${systemUrl(id)}/preview`, {
    method: 'POST',
    headers: jsonHeaders,
    body: JSON.stringify({ format }),
  })
  if (!response.ok)
    throw new ApiRequestError(
      `Failed to preview the design system: ${response.status}`,
      response.status
    )
  return {
    format,
    name: sampleName(response.headers.get('Content-Disposition'), format),
    file: await response.blob(),
  }
}
