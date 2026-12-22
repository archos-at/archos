import 'server-only'
import { zipSync } from 'fflate'
import { readFont } from '@/shared/document-design/compiler/font.mjs'
import { CONTENT_TYPES_PART, partNamed, readOoxmlEntries, xmlAttributes, xmlElements, type OoxmlEntries } from '@/lib/documents/ooxml-check'
import { DESIGN_SYSTEM_FILE_MAX_BYTES } from '../design-system-wire'
import { emptyReading, fontFile, namedPageSize, roundTo, say, type Reading } from './reading'

export const OFFICE_EXTENSIONS = ['.docx', '.dotx', '.pptx', '.potx', '.xlsx', '.xltx'] as const

const STOCK_SCHEMES = new Set(['Office', 'Office 2007 - 2010', 'Office 2013 - 2022'])

const THEME_COLORS = [
  ['lt1', 'color.paper'],
  ['dk1', 'color.ink'],
  ['dk2', 'color.text'],
  ['lt2', 'color.band'],
  ['accent1', 'color.accent'],
] as const
const SERIES_COLORS = ['accent2', 'accent3', 'accent4', 'accent5', 'accent6'] as const

const WORD_STYLES = [
  ['title', 'title'],
  ['heading 1', 'heading'],
  ['heading 2', 'subheading'],
  ['normal', 'body'],
  ['caption', 'small'],
  ['footer', 'footer'],
] as const

const FLAVOURS = {
  word: { folder: 'word', template: 'templates/report.dotx', slot: 'templates.docx', mediaType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.template' },
  slides: { folder: 'ppt', template: 'templates/deck.potx', slot: 'templates.pptx', mediaType: 'application/vnd.openxmlformats-officedocument.presentationml.template' },
  sheet: { folder: 'xl', template: 'templates/sheet.xltx', slot: 'templates.xlsx', mediaType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.template' },
} as const
type Flavour = keyof typeof FLAVOURS

const THEME_PART = /^(word|ppt|xl)\/theme\/theme\d+\.xml$/i

const MAIN_TYPES: Record<Flavour, readonly [string, string]> = {
  word: ['wordprocessingml.document.main+xml', 'wordprocessingml.template.main+xml'],
  slides: ['presentationml.presentation.main+xml', 'presentationml.template.main+xml'],
  sheet: ['spreadsheetml.sheet.main+xml', 'spreadsheetml.template.main+xml'],
}

const TWIPS_PER_MM = 1440 / 25.4

const decoder = new TextDecoder('utf-8', { fatal: false })

function flavourOf(name: string): Flavour {
  const extension = name.toLowerCase().slice(-5)
  if (extension === '.docx' || extension === '.dotx') return 'word'
  if (extension === '.pptx' || extension === '.potx') return 'slides'
  return 'sheet'
}

const isTemplateName = (name: string): boolean => /\.(dotx|potx|xltx)$/i.test(name)

function text(entries: OoxmlEntries, path: string): string | null {
  const part = partNamed(entries, path)
  return part ? decoder.decode(entries[part]) : null
}

interface Element {
  readonly attributes: Record<string, string>
  readonly body: string
}

const OPENING_TAG = /<(?:[\w.-]+:)?([\w.-]+)\b([^>]*?)(\/?)>/g
const CLOSING_TAG = /<\/(?:[\w.-]+:)?([\w.-]+)\s*>/g

function closingOf(xml: string, localName: string, from: number): RegExpExecArray | null {
  CLOSING_TAG.lastIndex = from
  for (let match = CLOSING_TAG.exec(xml); match; match = CLOSING_TAG.exec(xml)) if (match[1] === localName) return match
  return null
}

function elements(xml: string, localName: string): Element[] {
  const found: Element[] = []
  let inside = 0
  for (const match of xml.matchAll(OPENING_TAG)) {
    if (match.index < inside || match[1] !== localName) continue
    const start = match.index + match[0].length
    const closing = match[3] === '/' ? null : closingOf(xml, localName, start)
    if (match[3] !== '/' && !closing) break
    found.push({ attributes: xmlAttributes(match[2]), body: closing ? xml.slice(start, closing.index) : '' })
    if (closing) inside = closing.index + closing[0].length
  }
  return found
}

const first = (xml: string | undefined, localName: string): Element | null => (xml === undefined ? null : (elements(xml, localName)[0] ?? null))

function attribute(attributes: Record<string, string> | undefined, localName: string): string | undefined {
  if (!attributes) return undefined
  const key = Object.keys(attributes).find((name) => name === localName || name.endsWith(`:${localName}`))
  return key === undefined ? undefined : attributes[key]
}

function numberOf(value: string | undefined): number | null {
  if (value === undefined) return null
  const number = Number(value)
  return Number.isFinite(number) ? number : null
}

function relationships(entries: OoxmlEntries, part: string): Map<string, string> {
  const slash = part.lastIndexOf('/')
  const folder = part.slice(0, slash)
  const rels = text(entries, `${folder}/_rels/${part.slice(slash + 1)}.rels`)
  const targets = new Map<string, string>()
  for (const relationship of rels ? xmlElements(rels, 'Relationship') : []) {
    if (!relationship.Id || !relationship.Target || (relationship.TargetMode ?? '').toLowerCase() === 'external') continue
    targets.set(relationship.Id, resolvePath(folder, relationship.Target))
  }
  return targets
}

function resolvePath(folder: string, target: string): string {
  if (target.startsWith('/')) return target.slice(1)
  const parts = folder.split('/').filter(Boolean)
  for (const step of target.split('/')) {
    if (step === '..') parts.pop()
    else if (step !== '.' && step !== '') parts.push(step)
  }
  return parts.join('/')
}

function themeColor(scheme: string, name: string): string | null {
  const slot = first(scheme, name)
  if (!slot) return null
  const value = attribute(first(slot.body, 'srgbClr')?.attributes, 'val') ?? attribute(first(slot.body, 'sysClr')?.attributes, 'lastClr')
  return value && /^[0-9a-f]{6}$/i.test(value) ? `#${value.toLowerCase()}` : null
}

function readTheme(reading: Reading, entries: OoxmlEntries, flavour: Flavour): void {
  const path = Object.keys(entries)
    .filter((name) => THEME_PART.exec(name)?.[1].toLowerCase() === FLAVOURS[flavour].folder)
    .sort()[0]
  if (!path) return
  const xml = decoder.decode(entries[path])
  const colors = first(xml, 'clrScheme')
  if (colors && STOCK_SCHEMES.has(attribute(colors.attributes, 'name') ?? '')) {
    reading.notes.push(`${reading.file} keeps Office's own colours, so its colours say nothing about the office.`)
  } else if (colors) {
    for (const [name, slot] of THEME_COLORS) {
      const value = themeColor(colors.body, name)
      if (value) say(reading, slot, value, `${path} › ${name}`)
    }
    const series = SERIES_COLORS.map((name) => themeColor(colors.body, name)).filter((value): value is string => value !== null)
    if (series.length >= 3) say(reading, 'color.series', series, `${path} › accent2 to accent${series.length + 1}`)
  }
  const fonts = first(xml, 'fontScheme')
  if (fonts && STOCK_SCHEMES.has(attribute(fonts.attributes, 'name') ?? '')) {
    reading.notes.push(`${reading.file} keeps Office's own fonts, so its fonts say nothing about the office.`)
  } else if (fonts) {
    for (const [scheme, slot] of [['majorFont', 'heading'], ['minorFont', 'body']] as const) {
      const family = attribute(first(first(fonts.body, scheme)?.body, 'latin')?.attributes, 'typeface')?.trim()
      if (family) reading.faces.push({ slot, family, source: `${reading.file} › ${path} › ${scheme}` })
    }
  }
  const name = attribute(first(xml, 'theme')?.attributes, 'name')?.trim()
  if (name && colors && !STOCK_SCHEMES.has(attribute(colors.attributes, 'name') ?? '') && !/^Office/i.test(name)) {
    say(reading, 'name', name, `${path} › name`)
  }
}

interface WordStyle {
  readonly name: string
  readonly basedOn: string | undefined
  readonly size: number | null
  readonly line: { readonly line: number; readonly rule: string } | null
  readonly bold: boolean | null
  readonly color: string | null
}

const OFF = new Set(['0', 'false', 'off'])

function boldOf(run: string | undefined): boolean | null {
  const bold = first(run, 'b')
  return bold ? !OFF.has(attribute(bold.attributes, 'val') ?? '') : null
}

function colorOf(run: string | undefined): string | null {
  const color = first(run, 'color')?.attributes
  const value = attribute(color, 'val')
  return attribute(color, 'themeColor') ?? (value && /^[0-9a-f]{6}$/i.test(value) ? `#${value.toLowerCase()}` : null)
}

/** How the office's headings stand out. Office's own scheme colours headings by itself, so there colour says nothing. */
function sayTitles(reading: Reading, bold: boolean | null, color: string | null): void {
  const where = 'word/styles.xml › heading 1'
  if (bold !== null) say(reading, 'language.titles', bold ? 'strong' : 'quiet', where)
  const accent = reading.slots.get('color.accent')?.value
  if (accent && (color === 'accent1' || color === accent)) say(reading, 'language.accent', 'titles', where)
}

function spacingOf(xml: string | undefined): WordStyle['line'] {
  const spacing = first(xml, 'spacing')?.attributes
  const line = numberOf(attribute(spacing, 'line'))
  return line === null ? null : { line, rule: attribute(spacing, 'lineRule') ?? 'auto' }
}

function readWordStyles(reading: Reading, entries: OoxmlEntries): void {
  const xml = text(entries, 'word/styles.xml')
  if (!xml) return
  const defaults = first(xml, 'docDefaults')?.body
  const defaultSize = numberOf(attribute(first(first(defaults, 'rPrDefault')?.body, 'sz')?.attributes, 'val'))
  const defaultLine = spacingOf(first(defaults, 'pPrDefault')?.body)
  const styles = new Map<string, WordStyle>()
  for (const style of elements(xml, 'style')) {
    if (attribute(style.attributes, 'type') !== 'paragraph') continue
    const id = attribute(style.attributes, 'styleId')
    if (!id) continue
    const run = first(style.body, 'rPr')?.body
    styles.set(id, {
      bold: boldOf(run),
      color: colorOf(run),
      name: (attribute(first(style.body, 'name')?.attributes, 'val') ?? id).toLowerCase(),
      basedOn: attribute(first(style.body, 'basedOn')?.attributes, 'val'),
      size: numberOf(attribute(first(run, 'sz')?.attributes, 'val')),
      line: spacingOf(first(style.body, 'pPr')?.body),
    })
  }
  const inherited = <T>(id: string, read: (style: WordStyle) => T | null, fallback: T | null): T | null => {
    const seen = new Set<string>()
    for (let at: string | undefined = id; at && !seen.has(at); at = styles.get(at)?.basedOn) {
      seen.add(at)
      const style = styles.get(at)
      const value = style ? read(style) : null
      if (value !== null) return value
    }
    return fallback
  }
  for (const [wordName, size] of WORD_STYLES) {
    const id = [...styles].find(([, style]) => style.name === wordName)?.[0]
    if (!id) continue
    if (wordName === 'heading 1') sayTitles(reading, inherited(id, (style) => style.bold, null), inherited(id, (style) => style.color, null))
    const halfPoints = inherited(id, (style) => style.size, defaultSize)
    if (halfPoints === null || halfPoints <= 0) continue
    const points = roundTo(halfPoints / 2, 0.5)
    say(reading, `type.print.${size}.size`, points, `word/styles.xml › ${wordName}`)
    const line = inherited(id, (style) => style.line, defaultLine)
    if (!line || line.line <= 0) continue
    const leading = line.rule === 'auto' ? line.line / 240 : line.line / 20 / points
    if (leading >= 0.8 && leading <= 3) say(reading, `type.print.${size}.leading`, roundTo(leading, 0.05), `word/styles.xml › ${wordName} › spacing`)
  }
}

function readWordPage(reading: Reading, entries: OoxmlEntries): void {
  const xml = text(entries, 'word/document.xml')
  if (!xml) return
  const at = [...xml.matchAll(/<(?:[\w.-]+:)?sectPr\b/g)].at(-1)?.index
  if (at === undefined) return
  const section = xml.slice(at)
  const where = 'word/document.xml › sectPr'
  const size = first(section, 'pgSz')?.attributes
  const [width, height] = [numberOf(attribute(size, 'w')), numberOf(attribute(size, 'h'))]
  if (width && height) {
    const [w, h] = [width, height].map((twips) => twips / TWIPS_PER_MM)
    const named = namedPageSize(w, h)
    if (named) say(reading, 'page.size', named, `${where} › pgSz`)
    else reading.notes.push(`${reading.file} has a page of ${Math.round(w)} × ${Math.round(h)} mm, which is no page size a design system takes.`)
  }
  const margin = first(section, 'pgMar')?.attributes
  const mm = (name: string): number | null => {
    const twips = numberOf(attribute(margin, name))
    return twips === null || twips === 0 ? null : roundTo(Math.abs(twips) / TWIPS_PER_MM, 0.5)
  }
  const [top, bottom, left, right] = ['top', 'bottom', 'left', 'right'].map(mm)
  if (top) say(reading, 'page.margin.top', top, `${where} › pgMar top`)
  if (bottom) say(reading, 'page.margin.bottom', bottom, `${where} › pgMar bottom`)
  if (left && right) say(reading, 'page.margin.side', roundTo((left + right) / 2, 0.5), `${where} › pgMar left and right`)
}

function readSlideSizes(reading: Reading, entries: OoxmlEntries): void {
  const path = partNamed(entries, 'ppt/slideMasters/slideMaster1.xml')
  if (!path) return
  const xml = decoder.decode(entries[path])
  for (const [style, slot] of [['titleStyle', 'type.slide.title'], ['bodyStyle', 'type.slide.body']] as const) {
    const level = first(first(xml, style)?.body, 'lvl1pPr')?.body
    const hundredths = numberOf(attribute(first(level, 'defRPr')?.attributes, 'sz'))
    if (hundredths && hundredths > 0) say(reading, slot, roundTo(hundredths / 100, 0.5), `${path} › ${style}`)
  }
}

/** ECMA-376 obfuscates an embedded face: its first 32 bytes are XORed with the font key's GUID, bytes reversed. */
function deobfuscated(bytes: Uint8Array, fontKey: string): Uint8Array | null {
  const hex = fontKey.replace(/[{}-]/g, '')
  if (!/^[0-9a-f]{32}$/i.test(hex) || bytes.byteLength < 32) return null
  const key = Array.from({ length: 16 }, (_, index) => parseInt(hex.slice(30 - index * 2, 32 - index * 2), 16))
  const out = bytes.slice()
  for (let index = 0; index < 32; index += 1) out[index] ^= key[index % 16]
  return out
}

/** A PowerPoint `.fntdata` is an Embedded OpenType file; an uncompressed one carries the face at its end. */
function fromEmbeddedOpenType(bytes: Uint8Array): Uint8Array | null {
  if (bytes.byteLength < 16) return null
  const data = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const [size, fontSize, , flags] = [0, 4, 8, 12].map((at) => data.getUint32(at, true))
  if (size !== bytes.byteLength || fontSize > size || flags & 0x4) return null
  const face = bytes.slice(size - fontSize)
  if (flags & 0x10000000) for (let index = 0; index < face.length; index += 1) face[index] ^= 0x50
  return face
}

function pushFont(reading: Reading, bytes: Uint8Array | null, where: string, named: string, subset: boolean): void {
  const found = bytes ? fontFile(bytes, `${reading.file} › ${where}`, subset ? { subset } : {}) : null
  if (found) reading.files.push(found)
  else reading.notes.push(`${reading.file} embeds the face "${named}" in a form the import cannot read (${where}).`)
}

function readWordFonts(reading: Reading, entries: OoxmlEntries): void {
  const table = text(entries, 'word/fontTable.xml')
  if (!table) return
  const subset = /<(?:[\w.-]+:)?saveSubsetFonts\b(?![^>]*val="(?:0|false)")/.test(text(entries, 'word/settings.xml') ?? '')
  const targets = relationships(entries, 'word/fontTable.xml')
  for (const font of elements(table, 'font')) {
    const named = attribute(font.attributes, 'name') ?? 'unnamed'
    for (const style of ['embedRegular', 'embedBold', 'embedItalic', 'embedBoldItalic']) {
      const embed = first(font.body, style)?.attributes
      const target = targets.get(attribute(embed, 'id') ?? '')
      const key = attribute(embed, 'fontKey')
      if (!target || !key || !entries[target]) continue
      pushFont(reading, deobfuscated(entries[target], key), target, named, subset)
    }
  }
}

function readSlideFonts(reading: Reading, entries: OoxmlEntries): void {
  const xml = text(entries, 'ppt/presentation.xml')
  if (!xml) return
  const targets = relationships(entries, 'ppt/presentation.xml')
  for (const font of elements(xml, 'embeddedFont')) {
    const named = attribute(first(font.body, 'font')?.attributes, 'typeface') ?? 'unnamed'
    for (const style of ['regular', 'bold', 'italic', 'boldItalic']) {
      const target = targets.get(attribute(first(font.body, style)?.attributes, 'id') ?? '')
      if (!target || !entries[target]) continue
      const bytes = entries[target]
      pushFont(reading, readFont(bytes) ? bytes : fromEmbeddedOpenType(bytes), target, named, false)
    }
  }
}

const IMAGE_TYPES: Record<string, string> = { svg: 'image/svg+xml', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif' }

function readLogo(reading: Reading, entries: OoxmlEntries, flavour: Flavour): void {
  const parts =
    flavour === 'word'
      ? Object.keys(entries).filter((name) => /^word\/header\d*\.xml$/i.test(name))
      : flavour === 'slides'
        ? [partNamed(entries, 'ppt/slideMasters/slideMaster1.xml')].filter((name): name is string => name !== undefined)
        : []
  const pictures = new Set<string>()
  for (const part of parts) {
    const targets = relationships(entries, part)
    const xml = decoder.decode(entries[part])
    for (const blip of [...xmlElements(xml, 'blip'), ...xmlElements(xml, 'svgBlip')]) {
      const target = targets.get(attribute(blip, 'embed') ?? '')
      if (target && entries[target]) pictures.add(target)
    }
  }
  const svgs = [...pictures].filter((path) => path.toLowerCase().endsWith('.svg'))
  const rasters = [...pictures].filter((path) => !path.toLowerCase().endsWith('.svg'))
  const chosen = svgs.length === 1 ? svgs[0] : svgs.length === 0 && rasters.length === 1 ? rasters[0] : null
  if (!chosen) {
    if (pictures.size > 1) reading.notes.push(`${reading.file} shows ${pictures.size} pictures in its header, so none is plainly the logo.`)
    return
  }
  const extension = chosen.slice(chosen.lastIndexOf('.') + 1).toLowerCase()
  const svg = extension === 'svg'
  reading.files.push({
    kind: 'logo',
    path: svg ? 'assets/logo.svg' : null,
    slot: svg ? 'assets.logo' : undefined,
    source: `${reading.file} › ${chosen}`,
    mediaType: IMAGE_TYPES[extension] ?? 'application/octet-stream',
    bytes: entries[chosen],
  })
  if (!svg) reading.notes.push(`The logo of ${reading.file} is a ${extension.toUpperCase()} picture; a design system takes an SVG logo.`)
}

function readTemplate(reading: Reading, entries: OoxmlEntries, bytes: Uint8Array, flavour: Flavour): void {
  const { template, slot, mediaType } = FLAVOURS[flavour]
  let packaged = bytes
  if (!isTemplateName(reading.file)) {
    const part = partNamed(entries, CONTENT_TYPES_PART)
    if (!part) return
    const [document, asTemplate] = MAIN_TYPES[flavour]
    const types = decoder.decode(entries[part])
    if (!types.includes(document)) return
    packaged = zipSync({ ...entries, [part]: new TextEncoder().encode(types.replace(document, asTemplate)) })
  }
  if (packaged.byteLength > DESIGN_SYSTEM_FILE_MAX_BYTES) {
    reading.notes.push(`${reading.file} is larger than a design system's file may be, so it is not offered as a template.`)
    return
  }
  reading.files.push({ kind: 'template', path: template, slot, source: reading.file, mediaType, bytes: packaged })
}

export function readOfficeFile(file: string, bytes: Uint8Array): Reading {
  const reading = emptyReading(file, 'office')
  let entries: OoxmlEntries
  try {
    entries = readOoxmlEntries(bytes)
  } catch {
    reading.notes.push(`${file} is not an Office file the import can open.`)
    return reading
  }
  const flavour = flavourOf(file)
  readTheme(reading, entries, flavour)
  if (flavour === 'word') {
    readWordStyles(reading, entries)
    readWordPage(reading, entries)
    readWordFonts(reading, entries)
  }
  if (flavour === 'slides') {
    readSlideSizes(reading, entries)
    readSlideFonts(reading, entries)
  }
  readLogo(reading, entries, flavour)
  readTemplate(reading, entries, bytes, flavour)
  return reading
}
