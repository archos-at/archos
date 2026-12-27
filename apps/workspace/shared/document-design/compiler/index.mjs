import { createHash } from 'node:crypto'
import { contrastProblems, faceProblems, fileSlotProblems, fontProblems } from './checks.mjs'
import { FALLBACK_FOLDER, lookOf } from './look.mjs'
import { languageJson } from './language-json.mjs'
import { officeTheme } from './office-theme.mjs'
import { printCss } from './print-css.mjs'
import { FACE_SLOTS, shapeProblems } from './slots.mjs'
import { typstPreamble } from './typst.mjs'
import { vegaConfig } from './vega.mjs'
import { wordStyles } from './word-styles.mjs'
import { xlsxStyles } from './xlsx-styles.mjs'

export { shapeProblems } from './slots.mjs'
export { contrast, lift } from './color.mjs'
export { accentText } from './look.mjs'
export { readFont } from './font.mjs'
export { HOUSE_LANGUAGE, LANGUAGE, LANGUAGE_AXES, findingTone, languageOf, languageProblems, logoPlace, rulesFor, toneOf, withUsage } from './language.mjs'

export const SCOPES = ['platform', 'organization', 'project']
export const MANIFEST = 'manifest.json'
export const BUILD = {
  officeTheme: 'build/office-theme.xml',
  wordStyles: 'build/word-styles.json',
  xlsxStyles: 'build/xlsx-styles.json',
  printCss: 'build/print.css',
  typst: 'build/typst.typ',
  vega: 'build/vega.json',
}

/** Written only for a look that makes choices, and the picture only where its logo has one. */
export const LANGUAGE_BUILD = { language: 'build/language.json', logo: 'build/logo.png' }

export class DesignSystemRefused extends Error {
  constructor(problems) {
    super(`The design system is refused:\n${problems.map((p) => `  - ${p}`).join('\n')}`)
    this.name = 'DesignSystemRefused'
    this.problems = problems
  }
}

const json = (value) => `${JSON.stringify(value, null, 2)}\n`

function canonical(value) {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`
  if (value !== null && typeof value === 'object') {
    return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${canonical(value[key])}`).join(',')}}`
  }
  return JSON.stringify(value)
}

function revision(design, readme, files) {
  const hash = createHash('sha256')
  const encoder = new TextEncoder()
  const entries = [['design.json', encoder.encode(canonical(design))], ['README.md', encoder.encode(readme)], ...files]
  for (const [path, bytes] of entries.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) {
    hash.update(`${path}\0${bytes.byteLength}\0`)
    hash.update(bytes)
  }
  return hash.digest('hex')
}

function refuseIf(problems) {
  if (problems.length > 0) throw new DesignSystemRefused(problems)
}

function fallbackProblems(type, fallback) {
  return FACE_SLOTS.filter((slot) => !type[slot].licence.embed).flatMap((slot) => {
    const brand = fallback?.design?.type?.[slot]
    if (!brand) return [`type.${slot}.licence.embed is false, so PDF falls back to the brand face, and compile was given no brand default`]
    if (!brand.licence.embed) return [`the brand default's type.${slot} may not be embedded either`]
    return faceProblems(slot, brand, fallback.files).map((problem) => `the brand default's ${problem}`)
  })
}

function check(design, readme, files, scope, fallback) {
  const problems = shapeProblems(design)
  if (!SCOPES.includes(scope)) problems.push(`scope ${JSON.stringify(scope)} is not one of ${SCOPES.join(', ')}`)
  refuseIf(problems)
  refuseIf([
    ...contrastProblems(design),
    ...fontProblems(design.type, files),
    ...fileSlotProblems(design, files, readme),
    ...fallbackProblems(design.type, fallback),
  ])
}

const asBytes = (files) => new Map([...files].map(([path, content]) => [path, typeof content === 'string' ? new TextEncoder().encode(content) : content]))
const entry = ({ path, family, weight, style, office, licence, embed }) => ({ file: path, family, weight, style, office, licence, embed })

/** Throws DesignSystemRefused listing every problem, or returns manifest.json and build/ as `files` (path to text or bytes). `logoPng` is the logo drawn as a picture, for the formats that take no SVG alone. */
export function compile({ design, readme, files = new Map(), scope = 'platform', fallback, logoPng }) {
  const bytes = asBytes(files)
  const brand = fallback && { design: fallback.design, files: asBytes(fallback.files) }
  check(design, readme, bytes, scope, brand)
  const look = lookOf(design, bytes, brand, logoPng)
  const borrowed = look.printFonts.filter((font) => font.path.startsWith(`${FALLBACK_FOLDER}/`))
  const manifest = {
    name: design.name,
    scope,
    revision: revision(design, readme, new Map([...bytes, ...borrowed.map((font) => [font.path, font.bytes])])),
    fonts: [...look.fonts, ...borrowed].map(entry),
    lifted: look.lifted,
  }
  const out = new Map([
    [MANIFEST, json(manifest)],
    [BUILD.officeTheme, officeTheme(look)],
    [BUILD.wordStyles, json(wordStyles(look))],
    [BUILD.xlsxStyles, json(xlsxStyles(look))],
    [BUILD.printCss, printCss(look)],
    [BUILD.typst, typstPreamble(look)],
    [BUILD.vega, json(vegaConfig(look))],
    ...(look.spoken ? [[LANGUAGE_BUILD.language, json(languageJson(look))]] : []),
    ...(look.logo?.png ? [[LANGUAGE_BUILD.logo, look.logo.png]] : []),
    ...borrowed.map((font) => [font.path, font.bytes]),
  ])
  return { files: out, manifest }
}
