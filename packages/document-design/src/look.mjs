import { contrast, lift, lower, readable, TEXT_CONTRAST } from './color.mjs'
import { readFont } from './font.mjs'
import { findingTone, languageOf, toneOf } from './language.mjs'
import { logoOf } from './logo.mjs'
import { COLOR_SLOTS, FACE_SLOTS, FONT_KEY, PAGE_SIZES } from './slots.mjs'

const GENERIC = { heading: 'sans-serif', body: 'sans-serif', mono: 'monospace' }
export const FALLBACK_FOLDER = 'build/fonts'
const SEEN_ON_PAPER = 1.5

function palette(color, spoken) {
  const base = Object.fromEntries(COLOR_SLOTS.map((slot) => [slot, lower(color[slot].value)]))
  const lifted = []
  const graphic = (slot, value) => {
    const to = lift(lower(value), base)
    if (to !== lower(value)) lifted.push({ slot, from: lower(value), to })
    return to
  }
  const accent = spoken ? base.accent : graphic('accent', base.accent)
  const series = color.series.map((entry, index) => graphic(`series.${index}`, entry.value))
  return { color: { ...base, accent, series }, lifted }
}

function fontFiles(face, files, place = (path) => path) {
  return Object.entries(face.files).map(([key, path]) => {
    const [, weight, italic] = FONT_KEY.exec(key)
    const bytes = files.get(path)
    const facts = readFont(bytes)
    const { name: licence, embed } = face.licence
    return { path: place(path), bytes, family: face.family, weight: Number(weight), style: italic ? 'italic' : 'normal', office: facts.officeName, bold: facts.bold, panose: facts.panose, licence, embed }
  })
}

const quoted = (family) => `"${family.replace(/["\\]/g, '')}"`

function weights(fonts, weight) {
  const upright = fonts.filter((font) => font.style === 'normal')
  return {
    at: upright.find((font) => font.weight === weight),
    strong: upright.reduce((heaviest, font) => (font.weight > heaviest.weight ? font : heaviest)),
  }
}

function printFace(slot, face, fonts) {
  return { family: face.family, weight: face.weight, strong: weights(fonts, face.weight).strong.weight, stack: `${quoted(face.family)}, ${quoted(face.officeFallback)}, ${GENERIC[slot]}`, fonts }
}

function faceOf(slot, face, files, fallback) {
  const fonts = fontFiles(face, files)
  const { at, strong } = weights(fonts, face.weight)
  const brand = fallback?.design.type[slot]
  const pdf = face.licence.embed
    ? printFace(slot, face, fonts)
    : printFace(slot, brand, fontFiles(brand, fallback.files, (path) => `${FALLBACK_FOLDER}/${path.split('/').pop()}`))
  const heavier = fonts.filter((font) => font.style === 'normal' && font.weight > face.weight).sort((a, b) => a.weight - b.weight)[0] ?? at
  const named = (font) => ({ name: font.office, bold: font.bold })
  return { family: face.family, weight: face.weight, office: at.office, officeStrong: strong.office, named: { at: named(at), heavier: named(heavier), strong: named(strong) }, panose: at.panose, fonts, pdf }
}

function unique(fonts) {
  const byPath = new Map()
  for (const font of fonts) if (!byPath.has(font.path)) byPath.set(font.path, font)
  return [...byPath.values()].sort((a, b) => a.path.localeCompare(b.path))
}

/** The accent where it reads as text on paper and band, else its hue darkened (on a dark page, lightened) until it does. */
export const accentText = ({ color }) => readable(lower(color.accent.value), [color.paper.value, color.band.value])

function tonesOf(design, color, spoken) {
  const language = languageOf(design)
  const text = spoken ? accentText(design) : color.accent
  const of = (tone) => (tone === 'accent' ? text : color.ink)
  const finding = findingTone(language)
  const head = language.tables === 'head'
  const on = [color.paper, color.ink].sort((a, b) => contrast(b, color.accent) - contrast(a, color.accent))[0]
  return {
    accentText: text,
    title: of(toneOf(language, 'titles')),
    figure: of(toneOf(language, 'figures')),
    finding: of(finding),
    mark: color[finding],
    rest: finding === 'accent' ? color.series[0] : color.lineStrong,
    headGround: head ? color.accent : null,
    headRule: !head || contrast(color.accent, color.paper) < SEEN_ON_PAPER ? color.lineStrong : null,
    headText: !head ? color.muted : contrast(on, color.accent) >= TEXT_CONTRAST ? on : readable(on, [color.accent]),
  }
}

/** The checked design system as every carrier reads it: colours lifted, faces with their Office and PDF fonts. */
export function lookOf(design, files, fallback, logoPng) {
  const spoken = design.language !== undefined
  const { color, lifted } = palette(design.color, spoken)
  const face = Object.fromEntries(FACE_SLOTS.map((slot) => [slot, faceOf(slot, design.type[slot], files, fallback)]))
  const [width, height] = PAGE_SIZES[design.page.size]
  const faces = Object.values(face)
  const page = { size: design.page.size, width, height, ...design.page.margin }
  return {
    name: design.name,
    spoken,
    language: languageOf(design),
    color,
    tone: tonesOf(design, color, spoken),
    lifted,
    face,
    fonts: unique(faces.flatMap((f) => f.fonts)),
    printFonts: unique(faces.flatMap((f) => f.pdf.fonts)),
    print: design.type.print,
    slide: design.type.slide,
    page,
    logo: logoOf(design, languageOf(design), page, files, logoPng),
  }
}
