import 'server-only'
import {
  BUILD,
  DesignSystemRefused,
  MANIFEST,
  compile as compileSystem,
} from '@/shared/document-design/compiler/index.mjs'
import { isFolderPath } from '@/shared/document-design/compiler/slots.mjs'
import { FONTS_DIR, type DesignFolder } from './folder'

export type DesignJson = Record<string, unknown>

export type CompiledScope = 'organization' | 'project'

export interface DesignSource {
  readonly design: DesignJson
  readonly readme: string
  readonly files: ReadonlyMap<string, Uint8Array>
}

export interface CompiledSystem {
  readonly revision: string
  readonly files: ReadonlyMap<string, Uint8Array>
}

export type CompileOutcome = { readonly ok: true; readonly compiled: CompiledSystem; readonly lifted: unknown[] } | { readonly ok: false; readonly problems: string[] }

export const DESIGN_FILE = 'design.json'
export const README_FILE = 'README.md'

const SOURCE_FOLDERS: ReadonlyArray<readonly [string, readonly string[]]> = [
  ['fonts', ['.ttf', '.otf', '.txt', '.md']],
  ['assets', ['.svg']],
  ['templates', ['.dotx', '.potx', '.xltx']],
]

const FACE_FILE = ['.ttf', '.otf']

export function isSourcePath(path: string): boolean {
  return SOURCE_FOLDERS.some(([folder, extensions]) => isFolderPath(path, folder, [...extensions]))
}

export function isCompiledPath(path: string): boolean {
  return path === MANIFEST || path.startsWith('build/')
}

function namedFaces(design: DesignJson): Set<string> {
  const type = (design.type ?? {}) as Record<string, { files?: Record<string, unknown> } | undefined>
  return new Set(
    Object.values(type).flatMap((slot) =>
      slot && typeof slot.files === 'object' && slot.files !== null
        ? Object.values(slot.files).filter((path): path is string => typeof path === 'string')
        : [],
    ),
  )
}

/** The files the compiler and a run see: a face no slot names stays stored, unused, until design.json names it. */
export function filesInUse(design: DesignJson, files: ReadonlyMap<string, Uint8Array>): Map<string, Uint8Array> {
  const named = namedFaces(design)
  return new Map(
    [...files].filter(([path]) => !(path.startsWith(FONTS_DIR) && isFolderPath(path, 'fonts', FACE_FILE) && !named.has(path))),
  )
}

function asBytes(content: string | Uint8Array): Uint8Array {
  return typeof content === 'string' ? new TextEncoder().encode(content) : content
}

export function fallbackOf(folder: DesignFolder): { design: DesignJson; files: ReadonlyMap<string, Uint8Array> } {
  const design = folder.files.get(DESIGN_FILE)
  if (!design) throw new Error(`The brand default has no ${DESIGN_FILE}.`)
  return { design: JSON.parse(Buffer.from(design).toString('utf8')) as DesignJson, files: folder.files }
}

const LOGO_PIXELS = { width: 1200, height: 600 }
const POINTS_PER_INCH = 72
const MAX_DENSITY = 2400

/** The logo as a PNG, for an Office that draws no SVG; null where there is none or it cannot be drawn, and the SVG stands alone. */
export async function logoPicture({ design, files }: DesignSource): Promise<Uint8Array | null> {
  const path = (design.assets as { logo?: unknown } | undefined)?.logo
  const svg = design.language !== undefined && typeof path === 'string' ? files.get(path) : undefined
  if (!svg) return null
  try {
    const { default: sharp } = await import('sharp')
    const { width, height } = await sharp(svg).metadata()
    if (!width || !height) return null
    const density = Math.min(MAX_DENSITY, Math.max(1, POINTS_PER_INCH * Math.min(LOGO_PIXELS.width / width, LOGO_PIXELS.height / height)))
    return new Uint8Array(await sharp(svg, { density }).resize({ ...LOGO_PIXELS, fit: 'inside' }).timeout({ seconds: 5 }).png().toBuffer())
  } catch {
    return null
  }
}

export async function compileDesignSystem(source: DesignSource, scope: CompiledScope, fallback: DesignFolder): Promise<CompileOutcome> {
  const logoPng = (await logoPicture(source)) ?? undefined
  try {
    const { files, manifest } = compileSystem({
      design: source.design,
      readme: source.readme,
      files: filesInUse(source.design, source.files),
      scope,
      fallback: fallbackOf(fallback),
      logoPng,
    }) as { files: Map<string, string | Uint8Array>; manifest: { revision: string; lifted: unknown[] } }
    const compiled = new Map([...files].map(([path, content]): [string, Uint8Array] => [path, asBytes(content)]))
    return { ok: true, compiled: { revision: manifest.revision, files: compiled }, lifted: manifest.lifted }
  } catch (error) {
    if (error instanceof DesignSystemRefused) return { ok: false, problems: [...(error as { problems: string[] }).problems] }
    throw error
  }
}

export const COMPILED_FILES: readonly string[] = [MANIFEST, ...Object.values(BUILD as Record<string, string>)]
