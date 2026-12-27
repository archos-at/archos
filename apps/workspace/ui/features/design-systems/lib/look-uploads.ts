import type { DesignJson, FaceLicence, FaceSlot } from '@/adapters/api/design-systems-client'
import { readFont } from '@/shared/document-design/compiler/font.mjs'
import { FACE_SLOTS, FONT_KEY } from '@/shared/document-design/compiler/slots.mjs'
import { typefaceOf } from '@/shared/typefaces'

/** Files picked but not saved yet, by the path a save stores them at. */
export type Uploads = ReadonlyMap<string, Blob>

const FOLDERS = { logo: 'assets', letterhead: 'assets', docx: 'templates', pptx: 'templates', xlsx: 'templates' } as const
export type FileSlot = keyof typeof FOLDERS
export const FILE_SLOTS = Object.keys(FOLDERS) as FileSlot[]

const ZIP = 'PK'
const facesOf = (design: DesignJson): Record<string, FaceSlot> => design.type as Record<string, FaceSlot>

async function bytesOf(file: Blob): Promise<Uint8Array<ArrayBuffer>> {
  return new Uint8Array(await new Response(file).arrayBuffer())
}

/** A path of its own for every content, so a file the saved look names is never written over. */
async function freshPath(folder: string, name: string, bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))
  const mark = [...digest.subarray(0, 6)].map((byte) => byte.toString(16).padStart(2, '0')).join('')
  const dot = name.lastIndexOf('.')
  const stem = name.slice(0, dot).replace(/[^A-Za-z0-9_-]+/g, '-').slice(0, 60)
  return `${folder}/${stem}-${mark}${name.slice(dot).toLowerCase()}`
}

export async function takeSlotFile(slot: FileSlot, file: File): Promise<{ path: string } | { problem: string }> {
  const bytes = await bytesOf(file)
  const text = new TextDecoder().decode(slot === 'logo' || slot === 'letterhead' ? bytes : bytes.subarray(0, 2))
  const folder = FOLDERS[slot]
  if (folder === 'assets' && !text.includes('<svg')) return { problem: `assets.${slot} ${file.name} is not an SVG` }
  if (folder === 'templates' && text !== ZIP) return { problem: `templates.${slot} ${file.name} is not an Office file` }
  return { path: await freshPath(folder, file.name, bytes) }
}

export const nameSlotFile = (design: DesignJson, slot: FileSlot, path: string | null): void =>
  void (design[FOLDERS[slot]][slot] = path)

interface OwnFont {
  readonly file: File
  readonly path: string
  readonly family: string
  readonly key: string
}

export interface TakenFonts {
  readonly fonts: readonly OwnFont[]
  readonly refused: readonly string[]
}

async function readOwnFont(file: File): Promise<OwnFont | null> {
  const bytes = await bytesOf(file)
  const facts = readFont(bytes)
  const key = facts ? `${facts.weight}${facts.italic ? 'italic' : ''}` : ''
  if (!facts?.family || !FONT_KEY.test(key)) return null
  return { file, path: await freshPath('fonts', file.name, bytes), family: facts.family, key }
}

const isUpright = ({ key }: { key: string }): boolean => /^\d+$/.test(key)

export async function takeFonts(files: readonly File[], held: FaceSlot): Promise<TakenFonts> {
  const read = await Promise.all(files.map(readOwnFont))
  const family = read.find((font) => font && isUpright(font))?.family ?? held.family
  const upright = read.some((font) => font?.family === family && isUpright(font)) || family === held.family
  const fits = (font: OwnFont): boolean => font.family === family && upright
  const refused = files.flatMap(({ name }, at) => {
    const font = read[at]
    if (font && fits(font)) return []
    const stranger = font && font.family !== family
    return [stranger ? `${name} is the face "${font.family}", not "${family}"` : `${name} is not a TrueType or OpenType font`]
  })
  return { fonts: read.filter((font) => font !== null).filter(fits), refused }
}

const nearest = (keys: readonly string[], wanted: number): number =>
  keys.map(Number).reduce((best, weight) => (Math.abs(weight - wanted) < Math.abs(best - wanted) ? weight : best))

export function setFonts(design: DesignJson, slot: string, fonts: readonly OwnFont[], licence: FaceLicence): void {
  if (fonts.length === 0) return
  const faces = facesOf(design)
  const face = faces[slot]
  const { family } = fonts[0]
  const joins = face.family === family && !typefaceOf(family)
  const files = { ...(joins ? face.files : {}), ...Object.fromEntries(fonts.map(({ key, path }) => [key, path])) }
  const shared = FACE_SLOTS.filter((each: string) => each !== slot).map((each: string) => faces[each]).find((each: FaceSlot) => each.family === family)
  const weights = Object.keys(files).filter((key) => isUpright({ key }))
  Object.assign(face, {
    family,
    files,
    weight: joins ? face.weight : nearest(weights, slot === 'heading' ? 500 : 400),
    licence: joins ? face.licence : structuredClone(shared?.licence ?? licence),
  })
}

export function allowEmbedding(design: DesignJson, family: string, embed: boolean): void {
  for (const face of Object.values(facesOf(design))) if (face.family === family && face.licence) face.licence.embed = embed
}

const slotPaths = (design: DesignJson): string[] =>
  [...Object.values(design.assets), ...Object.values(design.templates)].filter((path): path is string => path !== null)

export const namedPaths = (design: DesignJson): string[] => [
  ...slotPaths(design),
  ...Object.values(facesOf(design)).flatMap((face) => Object.values(face.files ?? {})),
]

/** The logo, letterhead and templates a save took out of their slots and nothing mentions any more. */
export const replacedPaths = (before: DesignJson, after: DesignJson, words: string): string[] =>
  slotPaths(before).filter((path) => !slotPaths(after).includes(path) && !words.includes(path))
