import { languageProblems } from './language.mjs'

export const COLOR_SLOTS = ['paper', 'ink', 'text', 'muted', 'faint', 'line', 'lineStrong', 'band', 'accent', 'accentSoft']
export const FACE_SLOTS = ['heading', 'body', 'mono']
export const PRINT_SIZES = ['title', 'heading', 'subheading', 'body', 'figure', 'small', 'footer']
export const SLIDE_SIZES = ['cover', 'section', 'title', 'body', 'small']
export const PAGE_SIZES = { A3: [297, 420], A4: [210, 297], A5: [148, 210], Letter: [215.9, 279.4] }
export const SLIDE_SIZE = [254, 142.875]
export const SLIDE_FOOTER = 8
export const ASSET_SLOTS = ['logo', 'letterhead']
export const TEMPLATE_SLOTS = { docx: '.dotx', pptx: '.potx', xlsx: '.xltx' }
export const SERIES_RANGE = [3, 5]
export const FONT_KEY = /^([1-9]00)(italic)?$/

const HEX = /^#[0-9a-fA-F]{6}$/
const TOP = ['schema', 'name', 'color', 'type', 'page', 'assets', 'templates']
const OPTIONAL_TOP = ['slide', 'language']

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value)
const isText = (value) => typeof value === 'string' && value.trim() !== ''
const isPositive = (value) => typeof value === 'number' && Number.isFinite(value) && value > 0

function keys(problems, where, value, wanted, optional = []) {
  if (!isObject(value)) {
    problems.push(`${where} is missing or not an object`)
    return false
  }
  for (const key of wanted) if (!(key in value)) problems.push(`${where}.${key} is missing`)
  for (const key of Object.keys(value)) if (!wanted.includes(key) && !optional.includes(key)) problems.push(`${where}.${key} is not a slot`)
  return true
}

export function isFolderPath(path, folder, extensions) {
  if (typeof path !== 'string' || !path.startsWith(`${folder}/`)) return false
  if (path.split('/').some((part) => part === '' || part === '.' || part === '..')) return false
  return extensions.some((extension) => path.toLowerCase().endsWith(extension))
}

function color(problems, where, value) {
  if (!keys(problems, where, value, ['value', 'usage'])) return
  if (!HEX.test(value.value ?? '')) problems.push(`${where}.value ${JSON.stringify(value.value)} is not a six-digit hex colour`)
  if (!isText(value.usage)) problems.push(`${where}.usage is empty`)
}

function colors(problems, value) {
  if (!keys(problems, 'color', value, [...COLOR_SLOTS, 'series'])) return
  for (const slot of COLOR_SLOTS) if (slot in value) color(problems, `color.${slot}`, value[slot])
  const series = value.series
  if (!Array.isArray(series) || series.length < SERIES_RANGE[0] || series.length > SERIES_RANGE[1]) {
    problems.push(`color.series holds ${SERIES_RANGE[0]} to ${SERIES_RANGE[1]} colours`)
    return
  }
  series.forEach((entry, index) => color(problems, `color.series.${index}`, entry))
}

function face(problems, where, value) {
  if (!keys(problems, where, value, ['family', 'files', 'weight', 'officeFallback', 'licence', 'usage'])) return
  if (!isText(value.family)) problems.push(`${where}.family is empty`)
  if (!isText(value.officeFallback)) problems.push(`${where}.officeFallback is empty`)
  if (!isText(value.usage)) problems.push(`${where}.usage is empty`)
  if (!isObject(value.files) || Object.keys(value.files).length === 0) problems.push(`${where}.files names no font file`)
  for (const [key, path] of Object.entries(isObject(value.files) ? value.files : {})) {
    if (!FONT_KEY.test(key)) problems.push(`${where}.files.${key} is not a weight such as 400 or 400italic`)
    if (!isFolderPath(path, 'fonts', ['.ttf', '.otf'])) problems.push(`${where}.files.${key} is not a .ttf or .otf under fonts/`)
  }
  if (typeof value.weight !== 'number') problems.push(`${where}.weight ${JSON.stringify(value.weight)} is not a number such as 400`)
  else if (!isObject(value.files) || !(value.weight in value.files)) problems.push(`${where}.weight ${value.weight} has no file in ${where}.files`)
  if (keys(problems, `${where}.licence`, value.licence, ['name', 'text', 'embed'])) {
    if (!isText(value.licence.name)) problems.push(`${where}.licence.name is empty`)
    if (typeof value.licence.embed !== 'boolean') problems.push(`${where}.licence.embed is not true or false: may the face be embedded`)
    const text = value.licence.text
    if (text !== null && !isFolderPath(text, 'fonts', ['.txt', '.md'])) problems.push(`${where}.licence.text is not null or a .txt or .md under fonts/`)
  }
}

function sizes(problems, where, value, names, read) {
  if (!keys(problems, where, value, names)) return
  for (const name of names) if (name in value) read(`${where}.${name}`, value[name])
}

function type(problems, value) {
  if (!keys(problems, 'type', value, [...FACE_SLOTS, 'print', 'slide'])) return
  for (const slot of FACE_SLOTS) if (slot in value) face(problems, `type.${slot}`, value[slot])
  sizes(problems, 'type.print', value.print, PRINT_SIZES, (where, size) => {
    if (!keys(problems, where, size, ['size', 'leading'])) return
    if (!isPositive(size.size)) problems.push(`${where}.size is not a positive number of points`)
    if (!isPositive(size.leading)) problems.push(`${where}.leading is not a positive factor`)
  })
  sizes(problems, 'type.slide', value.slide, SLIDE_SIZES, (where, size) => {
    if (!isPositive(size)) problems.push(`${where} is not a positive number of points`)
  })
}

function page(problems, value) {
  if (!keys(problems, 'page', value, ['size', 'margin'])) return
  if (!(value.size in PAGE_SIZES)) problems.push(`page.size ${JSON.stringify(value.size)} is not one of ${Object.keys(PAGE_SIZES).join(', ')}`)
  sizes(problems, 'page.margin', value.margin, ['top', 'side', 'bottom'], (where, size) => {
    if (!isPositive(size)) problems.push(`${where} is not a positive number of millimetres`)
  })
}

function slide(problems, value) {
  if (!keys(problems, 'slide', value, ['margin', 'gap'])) return
  sizes(problems, 'slide.margin', value.margin, ['top', 'side', 'bottom'], (where, size) => {
    if (!isPositive(size)) problems.push(`${where} is not a positive number of millimetres`)
  })
  if (!isPositive(value.gap)) problems.push('slide.gap is not a positive number of millimetres')
  const [width, height] = SLIDE_SIZE
  const { top, side, bottom } = isObject(value.margin) ? value.margin : {}
  if (isPositive(bottom) && bottom < SLIDE_FOOTER) problems.push(`slide.margin.bottom ${bottom} leaves no room for the footer and page number: at least ${SLIDE_FOOTER} mm`)
  if (isPositive(side) && 4 * side > width) problems.push(`slide.margin.side ${side} leaves less than half the slide's ${width} mm width`)
  if (isPositive(top) && isPositive(bottom) && 2 * (top + bottom) > height) problems.push(`slide.margin.top and .bottom leave less than half the slide's ${height} mm height`)
}

function optionalPaths(problems, where, value, slots, folder) {
  if (!keys(problems, where, value, Object.keys(slots))) return
  for (const [slot, extension] of Object.entries(slots)) {
    const path = value[slot]
    if (path !== null && path !== undefined && !isFolderPath(path, folder, [extension])) {
      problems.push(`${where}.${slot} is not null or a ${extension} under ${folder}/`)
    }
  }
}

/** Every problem with the shape of design.json: a missing slot, an unknown key, a malformed value. */
export function shapeProblems(design) {
  const problems = []
  if (!keys(problems, 'design', design, TOP, OPTIONAL_TOP)) return problems
  if (design.schema !== 1) problems.push(`schema ${JSON.stringify(design.schema)} is not 1`)
  if (!isText(design.name)) problems.push('name is empty')
  colors(problems, design.color)
  type(problems, design.type)
  page(problems, design.page)
  if ('slide' in design) slide(problems, design.slide)
  if ('language' in design) problems.push(...languageProblems(design.language))
  optionalPaths(problems, 'assets', design.assets, Object.fromEntries(ASSET_SLOTS.map((slot) => [slot, '.svg'])), 'assets')
  optionalPaths(problems, 'templates', design.templates, TEMPLATE_SLOTS, 'templates')
  return problems
}
