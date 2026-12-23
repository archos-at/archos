import 'server-only'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { readFont } from '@/shared/document-design/compiler/font.mjs'
import { TYPEFACE_FILE_NAMES, bundledFontFiles, bundledFontPath, typefaceOf, type Typeface } from '@/shared/typefaces'
import type { DesignJson, DesignSource } from './compile'

const TYPEFACES_DIR = join(process.cwd(), 'shared', 'typefaces')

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

/** Whether this change put a stored file of another family into the slot: that file wins over the family's name. */
function takesAnotherFile(face: Face, before: Face | undefined, files: ReadonlyMap<string, Uint8Array>): boolean {
  return Object.entries(face.files ?? {}).some(([key, path]) => {
    if (typeof path !== 'string' || path === before?.files?.[key]) return false
    const family = readFont(files.get(path))?.family
    return family !== undefined && family !== face.family
  })
}

function bundledFace(face: Face, typeface: Typeface, slot: string): Face {
  const files = bundledFontFiles(typeface)
  return {
    ...face,
    files,
    weight: String(face.weight) in files ? face.weight : slot === 'heading' ? typeface.headingWeight : 400,
    officeFallback: typeface.officeFallback,
    licence: { name: 'OFL-1.1', text: bundledFontPath(typeface, 'OFL.txt'), embed: true },
  }
}

async function bundledFiles(typeface: Typeface): Promise<[string, Uint8Array][]> {
  return Promise.all(
    [...TYPEFACE_FILE_NAMES, 'OFL.txt'].map(async (name): Promise<[string, Uint8Array]> => [
      bundledFontPath(typeface, name),
      await readFile(join(TYPEFACES_DIR, `${typeface.file}-${name}`)),
    ]),
  )
}

/** Gives every face named by a bundled family its files and licence, unless the look holds files of that family itself or was just given another file. */
export async function withBundledTypefaces(source: DesignSource, before: DesignJson): Promise<DesignSource> {
  const type = { ...((source.design.type ?? {}) as Record<string, unknown>) }
  const held = (before.type ?? {}) as Record<string, Face | undefined>
  const files = new Map(source.files)
  for (const slot of ['heading', 'body']) {
    const face = type[slot] as Face | undefined
    const typeface = typeof face?.family === 'string' ? typefaceOf(face.family) : undefined
    if (!face || !typeface || holdsItsOwnFiles(face, files) || takesAnotherFile(face, held[slot], files)) continue
    type[slot] = bundledFace(face, typeface, slot)
    for (const [path, bytes] of await bundledFiles(typeface)) files.set(path, bytes)
  }
  return { ...source, design: { ...source.design, type } as DesignJson, files }
}
