import { contrast, ratio, TEXT_CONTRAST } from './color.mjs'
import { readFont } from './font.mjs'
import { languageOf } from './language.mjs'
import { FACE_SLOTS, FONT_KEY, TEMPLATE_SLOTS, isFolderPath } from './slots.mjs'

const TEXT_SLOTS = ['text', 'ink', 'muted', 'faint']
const GROUNDS = ['paper', 'band']
const ZIP = [0x50, 0x4b]

export function contrastProblems({ color, language }) {
  const problems = []
  const slots = languageOf({ language }).accent === 'findings' ? TEXT_SLOTS : [...TEXT_SLOTS, 'accent']
  for (const slot of slots) {
    for (const ground of GROUNDS) {
      const [fore, back] = [color[slot].value, color[ground].value]
      if (contrast(fore, back) < TEXT_CONTRAST) {
        problems.push(`color.${slot} ${fore} reaches ${ratio(fore, back)}:1 against ${ground} ${back}; text needs ${TEXT_CONTRAST}:1`)
      }
    }
  }
  return problems
}

function fileProblems(where, path, files) {
  const font = files.get(path)
  if (font === undefined) return { problems: [`${where} ${path} is not in the design system`] }
  const facts = readFont(font)
  if (facts === null) return { problems: [`${where} ${path} is not a TrueType or OpenType font`] }
  return { problems: [], facts }
}

export function faceProblems(slot, face, files) {
  const problems = []
  for (const [key, path] of Object.entries(face.files)) {
    const where = `type.${slot}.files.${key}`
    const { problems: missing, facts } = fileProblems(where, path, files)
    problems.push(...missing)
    if (!facts) continue
    const [, weight, italic] = FONT_KEY.exec(key)
    if (facts.family !== face.family) problems.push(`${where} ${path} is the face "${facts.family}", not "${face.family}"`)
    if (facts.weight !== Number(weight)) problems.push(`${where} ${path} has the weight ${facts.weight}, not ${weight}`)
    if (facts.italic !== Boolean(italic)) problems.push(`${where} ${path} is ${facts.italic ? '' : 'not '}italic`)
  }
  if (face.licence.text !== null && !files.has(face.licence.text)) {
    problems.push(`type.${slot}.licence.text ${face.licence.text} is not in the design system`)
  }
  return problems
}

export function fontProblems(type, files) {
  const problems = FACE_SLOTS.flatMap((slot) => faceProblems(slot, type[slot], files))
  const licences = new Map()
  for (const slot of FACE_SLOTS) {
    const { name, embed } = type[slot].licence
    for (const path of Object.values(type[slot].files)) {
      const seen = licences.get(path)
      if (seen && (seen.name !== name || seen.embed !== embed)) problems.push(`${path} carries two licence entries, in type.${seen.slot} and type.${slot}`)
      licences.set(path, { slot, name, embed })
    }
  }
  const named = new Set(licences.keys())
  for (const path of files.keys()) {
    if (isFolderPath(path, 'fonts', ['.ttf', '.otf']) && !named.has(path)) {
      problems.push(`${path} is a font no type slot names, so it carries no licence entry`)
    }
  }
  return problems
}

export function fileSlotProblems(design, files, readme) {
  const problems = []
  if (typeof readme !== 'string' || (!design.language && readme.trim() === '')) problems.push('README.md is empty: it holds the rules')
  for (const [slot, path] of Object.entries(design.assets)) {
    if (path === null) continue
    const bytes = files.get(path)
    if (bytes === undefined) problems.push(`assets.${slot} ${path} is not in the design system`)
    else if (!new TextDecoder().decode(bytes).includes('<svg')) problems.push(`assets.${slot} ${path} is not an SVG`)
  }
  for (const slot of Object.keys(TEMPLATE_SLOTS)) {
    const path = design.templates[slot]
    if (path === null) continue
    const bytes = files.get(path)
    if (bytes === undefined) problems.push(`templates.${slot} ${path} is not in the design system`)
    else if (bytes[0] !== ZIP[0] || bytes[1] !== ZIP[1]) problems.push(`templates.${slot} ${path} is not an Office file`)
  }
  return problems
}
