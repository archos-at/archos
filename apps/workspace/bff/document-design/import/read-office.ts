import 'server-only'
import { zipSync } from 'fflate'
import { readFont } from '@/shared/document-design/compiler/font.mjs'
import { CONTENT_TYPES_PART, partNamed, readOoxmlEntries, type OoxmlEntries } from '@/lib/documents/ooxml-check'
import { DESIGN_SYSTEM_FILE_MAX_BYTES } from '../design-system-wire'
import { attribute, decoder, elements, first, hexOf, isColoured, numberOf, relationships, switched, text } from './office-xml'
import { readLogo } from './read-logo'
import { readWordFurniture, readWordTables } from './read-word-page'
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

function flavourOf(name: string): Flavour {
  const extension = name.toLowerCase().slice(-5)
  if (extension === '.docx' || extension === '.dotx') return 'word'
  if (extension === '.pptx' || extension === '.potx') return 'slides'
  return 'sheet'
}

const isTemplateName = (name: string): boolean => /\.(dotx|potx|xltx)$/i.test(name)

function themeColor(scheme: string, name: string): string | null {
  const slot = first(scheme, name)
  if (!slot) return null
  const value = attribute(first(slot.body, 'srgbClr')?.attributes, 'val') ?? attribute(first(slot.body, 'sysClr')?.attributes, 'lastClr')
  return hexOf(value)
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

interface HeadingColor {
  readonly value: string | null
  readonly theme: string | undefined
}

interface WordStyle {
  readonly name: string
  readonly basedOn: string | undefined
  readonly size: number | null
  readonly line: { readonly line: number; readonly rule: string } | null
  readonly bold: boolean | null
  readonly color: HeadingColor | null
  readonly face: string | null
  readonly align: string | null
  readonly caps: boolean | null
  readonly before: number | null
}

const WORDS_OWN_HEADINGS = new Set(['#0f4761', '#1f3763', '#1f4d78', '#2e74b5', '#2f5496', '#365f91', '#4f81bd', '#17365d', '#243f60'])
const WORDS_OWN_FACES = new Set(['Aptos', 'Aptos Display', 'Calibri', 'Calibri Light', 'Cambria', 'Times New Roman'])
const ROOM_ABOVE_TITLE_MM = 15

function colorOf(run: string | undefined): HeadingColor | null {
  const color = first(run, 'color')?.attributes
  if (!color) return null
  return { value: hexOf(attribute(color, 'val')), theme: attribute(color, 'themeColor') }
}

function faceOf(run: string | undefined): string | null {
  const faces = first(run, 'rFonts')?.attributes
  if (attribute(faces, 'asciiTheme')) return null
  return (attribute(faces, 'ascii') ?? attribute(faces, 'hAnsi'))?.trim() || null
}

interface Titles {
  readonly where: string
  readonly bold: boolean | null
  readonly color: HeadingColor | null
  readonly align: string | null
  readonly caps: boolean | null
  readonly before: number | null
}

/** Office's own scheme colours headings by itself, so a colour taken from its first accent says nothing. */
function headingAccent(reading: Reading, color: HeadingColor | null): string | null {
  const accent = reading.slots.get('color.accent')?.value
  if (!color) return null
  if (color.theme === 'accent1') return typeof accent === 'string' ? accent : null
  if (!color.value || !isColoured(color.value) || (!color.theme && color.value !== accent && WORDS_OWN_HEADINGS.has(color.value))) return null
  return color.value
}

function sayTitles(reading: Reading, { where, bold, color, align, caps, before }: Titles): void {
  if (bold !== null) say(reading, 'language.titles', bold ? 'strong' : 'quiet', where)
  const accent = headingAccent(reading, color)
  if (accent) {
    reading.slots.set('color.accent', { value: accent, source: `${reading.file} › ${where} › color` })
    say(reading, 'language.accent', 'titles', where)
  }
  if (align === 'center' || align === null || align === 'left' || align === 'start') say(reading, 'language.align', align === 'center' ? 'center' : 'left', where)
  else reading.notes.push(`${reading.file} sets its titles ${align === 'right' || align === 'end' ? 'flush right' : 'justified'}; a choice knows left and center, so the words have to say it.`)
  if (caps) reading.notes.push(`${reading.file} sets its titles in capitals; no choice holds that, so the words have to say it.`)
  const room = before === null ? 0 : Math.round(before / TWIPS_PER_MM)
  if (room >= ROOM_ABOVE_TITLE_MM) reading.notes.push(`${reading.file} leaves ${room} mm above its title; no slot holds that, so the words have to say it.`)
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
    const paragraph = first(style.body, 'pPr')?.body
    const run = first(paragraph === undefined ? style.body : style.body.replace(paragraph, ''), 'rPr')?.body
    styles.set(id, {
      bold: switched(run, 'b'),
      color: colorOf(run),
      face: faceOf(run),
      align: attribute(first(paragraph, 'jc')?.attributes, 'val') ?? null,
      caps: switched(run, 'caps'),
      before: numberOf(attribute(first(paragraph, 'spacing')?.attributes, 'before')),
      name: (attribute(first(style.body, 'name')?.attributes, 'val') ?? id).toLowerCase(),
      basedOn: attribute(first(style.body, 'basedOn')?.attributes, 'val'),
      size: numberOf(attribute(first(run, 'sz')?.attributes, 'val')),
      line: spacingOf(paragraph),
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
  const idOf = (wordName: string) => [...styles].find(([, style]) => style.name === wordName)?.[0]
  const [heading, title] = [idOf('heading 1'), idOf('title')]
  const standsOut = heading ?? title
  if (standsOut) {
    const top = title ?? standsOut
    sayTitles(reading, {
      where: `word/styles.xml › ${heading ? 'heading 1' : 'title'}`,
      bold: inherited(standsOut, (style) => style.bold, null),
      color: inherited(standsOut, (style) => style.color, null),
      align: inherited(top, (style) => style.align, null),
      caps: inherited(top, (style) => style.caps, null),
      before: inherited(top, (style) => style.before, null),
    })
  }
  const defaultFace = faceOf(first(defaults, 'rPrDefault')?.body)
  const stated = (id: string | undefined) => (id ? inherited(id, (style) => style.face, null) : null) ?? (defaultFace && !WORDS_OWN_FACES.has(defaultFace) ? defaultFace : null)
  for (const [slot, id] of [['heading', standsOut], ['body', idOf('normal')]] as const) {
    const family = stated(id)
    if (family) reading.faces.unshift({ slot, family, source: `${reading.file} › word/styles.xml › rFonts` })
  }
  for (const [wordName, size] of WORD_STYLES) {
    const id = idOf(wordName)
    if (!id) continue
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

const UNEQUAL_MM = 5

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
  if (left && right && Math.abs(left - right) > UNEQUAL_MM) {
    reading.notes.push(`${reading.file} has ${left} mm on the left and ${right} mm on the right; a design system takes one side margin, so the middle stands. Its Word template keeps both.`)
  }
  const columns = numberOf(attribute(first(section, 'cols')?.attributes, 'num'))
  if (columns && columns > 1) reading.notes.push(`${reading.file} sets its text in ${columns} columns; no choice holds that, so the words have to say it.`)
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
    readWordTables(reading, entries)
    readWordFurniture(reading, entries)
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
