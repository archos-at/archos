import { Buffer } from 'node:buffer'
import { logoPlace } from './language.mjs'
import { SLIDE_SIZE } from './slots.mjs'

const PAGE_BOX = [45, 10]
const SLIDE_BOX = [40, 7.6]
const FOOTER_BOX = [40, 6.4]
const SLIDE_MARGIN = { top: 11.43, side: 15.24, bottom: 11.43 }
const PNG_SIGNATURE = '89504e470d0a1a0a'
const WIDTH = /\swidth\s*=\s*["']([^"']+)["']/
const HEIGHT = /\sheight\s*=\s*["']([^"']+)["']/
const DRAWN = /<(?:path|rect|circle|ellipse|polygon|polyline|line|text|use)\b/

const isPng = (bytes) => Buffer.from(bytes.subarray(0, 8)).toString('hex') === PNG_SIGNATURE

function ratioOf(svg) {
  const tag = /<svg\b[^>]*>/.exec(svg)?.[0] ?? ''
  const box = /\bviewBox\s*=\s*["']([^"']+)["']/.exec(tag)?.[1].trim().split(/[\s,]+/).map(Number)
  const side = (pattern) => Number.parseFloat(pattern.exec(tag)?.[1] ?? '')
  const [width, height] = box?.length === 4 ? box.slice(2) : [side(WIDTH), side(HEIGHT)]
  return width > 0 && height > 0 ? width / height : 1
}

/** The picture inside an SVG that only wraps one. */
function wrappedPng(svg) {
  if (DRAWN.test(svg)) return null
  const pictures = [...svg.matchAll(/\bhref\s*=\s*["']data:image\/png;base64,([^"']+)["']/g)]
  if (pictures.length !== 1) return null
  const bytes = new Uint8Array(Buffer.from(pictures[0][1], 'base64'))
  return isPng(bytes) ? bytes : null
}

const rounded = (box) => Object.fromEntries(Object.entries(box).map(([key, value]) => [key, Math.round(value * 100) / 100]))

function fitted(ratio, [width, height]) {
  const h = Math.min(height, width / ratio)
  return { w: h * ratio, h }
}

const across = (side, margin, width, w) => (side === 'left' ? margin : width - margin - w)

function onPage(ratio, { edge, side }, page) {
  const margin = page[edge]
  const { w, h } = fitted(ratio, [PAGE_BOX[0], Math.min(PAGE_BOX[1], margin * 0.5)])
  const y = edge === 'top' ? (margin - h) / 2 : page.height - margin + (margin - h) / 2
  return rounded({ x: across(side, page.side, page.width, w), y, w, h })
}

function onSlide(ratio, { edge, side }, own) {
  const margin = own ?? SLIDE_MARGIN
  const [width, height] = SLIDE_SIZE
  const { w, h } = fitted(ratio, edge === 'top' ? SLIDE_BOX : FOOTER_BOX)
  const y = edge === 'top' ? Math.max(5, (margin.top - h) / 2) : height - margin.bottom
  return rounded({ x: across(side, margin.side, width, w), y, w, h })
}

/** The office's logo as every format places it, in millimetres from the top left; null where the look has none or makes no choices. */
export function logoOf(design, language, page, files, png) {
  const path = design.assets.logo
  if (path === null || path === undefined || !design.language) return null
  const svg = new TextDecoder().decode(files.get(path))
  const ratio = ratioOf(svg)
  const place = logoPlace(language)
  const picture = png && isPng(png) ? png : wrappedPng(svg)
  return { path, svg, png: picture, ...place, page: onPage(ratio, place, page), slide: onSlide(ratio, place, design.slide?.margin) }
}
