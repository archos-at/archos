import 'server-only'
import { createHash } from 'node:crypto'
import { readdir, readFile } from 'node:fs/promises'
import { join, relative, sep } from 'node:path'
import { z } from 'zod'

export const MANIFEST_FILE = 'manifest.json'

export const FONTS_DIR = 'fonts/'

const manifestSchema = z
  .object({
    name: z.string().min(1),
    scope: z.string().min(1),
    revision: z.string().regex(/^[0-9a-f]{64}$/),
    fonts: z.array(z.object({ file: z.string(), embed: z.boolean().optional() }).passthrough()).default([]),
  })
  .passthrough()

export type DesignManifest = z.infer<typeof manifestSchema>

export interface DesignFolder {
  readonly id: string
  readonly manifest: DesignManifest
  readonly files: ReadonlyMap<string, Uint8Array>
  readonly projectId?: string | null
  /** The office's own words, which the rules in `README.md` are made of. */
  readonly words?: string
}

export interface LocalisedDesignSystem {
  readonly id: string
  readonly projectId: string | null
  readonly name: string
  readonly scope: string
  readonly revision: string
  readonly locale: string
  readonly manifest: DesignManifest & { readonly locale: string }
  readonly files: ReadonlyMap<string, Uint8Array>
  readonly words?: string
}

export interface ServedDesignSystem {
  readonly name: string
  readonly scope: string
  readonly revision: string
  readonly files: { path: string; base64: string }[]
}

export async function readDesignFolder(dir: string, id: string): Promise<DesignFolder> {
  const entries = await readdir(dir, { recursive: true, withFileTypes: true })
  const files = new Map<string, Uint8Array>()
  for (const entry of entries.filter((found) => found.isFile())) {
    const absolute = join(entry.parentPath, entry.name)
    files.set(relative(dir, absolute).split(sep).join('/'), await readFile(absolute))
  }
  return designFolder(id, files, null)
}

export function designFolder(id: string, files: ReadonlyMap<string, Uint8Array>, projectId: string | null): DesignFolder {
  const manifest = files.get(MANIFEST_FILE)
  if (!manifest) throw new Error(`The design system ${id} has no ${MANIFEST_FILE}.`)
  return { id, manifest: manifestSchema.parse(JSON.parse(Buffer.from(manifest).toString('utf8'))), files, projectId }
}

export function localRevision(revision: string, scope: string, locale: string): string {
  return createHash('sha256').update(`${revision}\n${scope}\n${locale}`).digest('hex')
}

export function localised(folder: DesignFolder, locale: string): LocalisedDesignSystem {
  const { name, scope } = folder.manifest
  const revision = localRevision(folder.manifest.revision, scope, locale)
  const manifest = { ...folder.manifest, locale }
  const embedded = new Set(folder.manifest.fonts.filter((font) => font.embed === true).map((font) => font.file))
  const files = new Map(
    [...folder.files]
      .filter(([path]) => !path.startsWith(FONTS_DIR) || embedded.has(path))
      .map(([path, bytes]): [string, Uint8Array] => [
        path,
        path === MANIFEST_FILE ? Buffer.from(`${JSON.stringify(manifest, null, 2)}\n`) : bytes,
      ])
      .sort(([a], [b]) => (a < b ? -1 : 1)),
  )
  return { id: folder.id, projectId: folder.projectId ?? null, name, scope, revision, locale, manifest, files, words: folder.words }
}

export function served(system: LocalisedDesignSystem): ServedDesignSystem {
  const files = [...system.files].map(([path, bytes]) => ({ path, base64: Buffer.from(bytes).toString('base64') }))
  return { name: system.name, scope: system.scope, revision: system.revision, files }
}
