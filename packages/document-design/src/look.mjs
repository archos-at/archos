import { lift, lower } from './color.mjs'
import { readFont } from './font.mjs'
import { languageOf } from './language.mjs'
import { COLOR_SLOTS, FACE_SLOTS, FONT_KEY, PAGE_SIZES } from './slots.mjs'

const GENERIC = { heading: 'sans-serif', body: 'sans-serif', mono: 'monospace' }
export const FALLBACK_FOLDER = 'build/fonts'

function palette(color) {
  const base = Object.fromEntries(COLOR_SLOTS.map((slot) => [slot, lower(color[slot].value)]))
  const lifted = []
  const graphic = (slot, value) => {
    const to = lift(lower(value), base)
    if (to !== lower(value)) lifted.push({ slot, from: lower(value), to })
    return to
  }
  const accent = graphic('accent', base.accent)
  const series = color.series.map((entry, index) => graphic(`series.${index}`, entry.value))
  return { color: { ...base, accent, series }, lifted }
}

function fontFiles(face, files, place = (path) => path) {
  return Object.entries(face.files).map(([key, path]) => {
    const [, weight, italic] = FONT_KEY.exec(key)
    const bytes = files.get(path)
    const facts = readFont(bytes)
    const { name: licence, embed } = face.licence
    return { path: place(path), bytes, family: face.family, weight: Number(weight), style: italic ? 'italic' : 'normal', office: facts.officeName, panose: facts.panose, licence, embed }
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
  return { family: face.family, weight: face.weight, office: at.office, officeStrong: strong.office, panose: at.panose, fonts, pdf }
}

function unique(fonts) {
  const byPath = new Map()
  for (const font of fonts) if (!byPath.has(font.path)) byPath.set(font.path, font)
  return [...byPath.values()].sort((a, b) => a.path.localeCompare(b.path))
}

/** The checked design system as every carrier reads it: colours lifted, faces with their Office and PDF fonts. */
export function lookOf(design, files, fallback) {
  const { color, lifted } = palette(design.color)
  const face = Object.fromEntries(FACE_SLOTS.map((slot) => [slot, faceOf(slot, design.type[slot], files, fallback)]))
  const [width, height] = PAGE_SIZES[design.page.size]
  const faces = Object.values(face)
  return {
    name: design.name,
    language: languageOf(design),
    color,
    lifted,
    face,
    fonts: unique(faces.flatMap((f) => f.fonts)),
    printFonts: unique(faces.flatMap((f) => f.pdf.fonts)),
    print: design.type.print,
    slide: design.type.slide,
    page: { size: design.page.size, width, height, ...design.page.margin },
  }
}
