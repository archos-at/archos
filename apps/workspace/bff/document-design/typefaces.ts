import 'server-only'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { readFont } from '@/shared/document-design/compiler/font.mjs'
import { typefaceOf, type Typeface } from '@/shared/typefaces'
import type { DesignJson, DesignSource } from './compile'
import { FONTS_DIR } from './folder'

const TYPEFACES_DIR = join(process.cwd(), 'shared', 'typefaces')

const FILES = { '400': 'Regular.ttf', '400italic': 'Italic.ttf', '600': 'Semibold.ttf' } as const

interface Face extends Record<string, unknown> {
  family?: unknown
  weight?: unknown
  files?: Record<string, unknown>
}

function holdsItsOwnFiles(face: Face, files: ReadonlyMap<string, Uint8Array>): boolean {
  const paths = Object.values(face.files ?? {})
  return (
    paths.length > 0 &&
    paths.every((path) => typeof path === 'string' && files.has(path) && readFont(files.get(path))?.family === face.family)
  )
}

const bundledPath = (typeface: Typeface, name: string): string => `${FONTS_DIR}${typeface.file}-${name}`

function bundledFace(face: Face, typeface: Typeface, slot: string): Face {
  const files = Object.fromEntries(Object.entries(FILES).map(([key, name]) => [key, bundledPath(typeface, name)]))
  return {
    ...face,
    files,
    weight: String(face.weight) in FILES ? face.weight : slot === 'heading' ? typeface.headingWeight : 400,
    officeFallback: typeface.officeFallback,
    licence: { name: 'OFL-1.1', text: bundledPath(typeface, 'OFL.txt'), embed: true },
  }
}

async function bundledFiles(typeface: Typeface): Promise<[string, Uint8Array][]> {
  return Promise.all(
    [...Object.values(FILES), 'OFL.txt'].map(async (name): Promise<[string, Uint8Array]> => [
      bundledPath(typeface, name),
      await readFile(join(TYPEFACES_DIR, `${typeface.file}-${name}`)),
    ]),
  )
}

/** Gives every face named by a bundled family its files and licence, unless the look holds files of that family itself. */
export async function withBundledTypefaces(source: DesignSource): Promise<DesignSource> {
  const type = { ...((source.design.type ?? {}) as Record<string, unknown>) }
  const files = new Map(source.files)
  for (const slot of ['heading', 'body']) {
    const face = type[slot] as Face | undefined
    const typeface = typeof face?.family === 'string' ? typefaceOf(face.family) : undefined
    if (!face || !typeface || holdsItsOwnFiles(face, files)) continue
    type[slot] = bundledFace(face, typeface, slot)
    for (const [path, bytes] of await bundledFiles(typeface)) files.set(path, bytes)
  }
  return { ...source, design: { ...source.design, type } as DesignJson, files }
}
