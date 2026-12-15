import 'server-only'
import { createHash } from 'node:crypto'
import { readdir, readFile } from 'node:fs/promises'
import { join, relative, sep } from 'node:path'
import { z } from 'zod'

export const MANIFEST_FILE = 'manifest.json'

const FONTS_DIR = 'fonts/'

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
  readonly manifest: DesignManifest
  readonly files: ReadonlyMap<string, Uint8Array>
}

export interface ServedDesignSystem {
  readonly name: string
  readonly scope: string
  readonly revision: string
  readonly files: { path: string; base64: string }[]
}

export async function readDesignFolder(dir: string): Promise<DesignFolder> {
  const entries = await readdir(dir, { recursive: true, withFileTypes: true })
  const files = new Map<string, Uint8Array>()
  for (const entry of entries.filter((found) => found.isFile())) {
    const absolute = join(entry.parentPath, entry.name)
    files.set(relative(dir, absolute).split(sep).join('/'), await readFile(absolute))
  }
  const manifest = files.get(MANIFEST_FILE)
  if (!manifest) throw new Error(`The design system at ${dir} has no ${MANIFEST_FILE}.`)
  return { manifest: manifestSchema.parse(JSON.parse(Buffer.from(manifest).toString('utf8'))), files }
}

export function servedWithLocale(folder: DesignFolder, locale: string): ServedDesignSystem {
  const revision = createHash('sha256').update(`${folder.manifest.revision}\n${locale}`).digest('hex')
  const manifest = Buffer.from(`${JSON.stringify({ ...folder.manifest, locale }, null, 2)}\n`)
  const embedded = new Set(folder.manifest.fonts.filter((font) => font.embed === true).map((font) => font.file))
  const files = [...folder.files]
    .filter(([path]) => !path.startsWith(FONTS_DIR) || embedded.has(path))
    .map(([path, bytes]) => ({ path, base64: Buffer.from(path === MANIFEST_FILE ? manifest : bytes).toString('base64') }))
    .sort((a, b) => (a.path < b.path ? -1 : 1))
  return { name: folder.manifest.name, scope: folder.manifest.scope, revision, files }
}
