import 'server-only'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { create, type Font } from 'fontkit'
import type { Op } from './marks'

const FONTS = join(process.cwd(), 'public', 'excalidraw', 'fonts')

interface Family {
  directory: string
  unitsPerEm: number
  ascender: number
  descender: number
  lineHeight: number
}

const LIBERATION: Family = { directory: 'Liberation', unitsPerEm: 2048, ascender: 1854, descender: -434, lineHeight: 1.15 }

/** By the number Excalidraw writes in `fontFamily`, with the metrics it sets lines by. */
const FAMILIES: Readonly<Record<number, Family>> = {
  1: { directory: 'Virgil', unitsPerEm: 1000, ascender: 886, descender: -374, lineHeight: 1.25 },
  2: { ...LIBERATION, ascender: 1577, descender: -471 },
  3: { directory: 'Cascadia', unitsPerEm: 2048, ascender: 1900, descender: -480, lineHeight: 1.2 },
  5: { directory: 'Excalifont', unitsPerEm: 1000, ascender: 886, descender: -374, lineHeight: 1.25 },
  6: { directory: 'Nunito', unitsPerEm: 1000, ascender: 1011, descender: -353, lineHeight: 1.35 },
  7: { directory: 'Lilita', unitsPerEm: 1000, ascender: 923, descender: -220, lineHeight: 1.15 },
  8: { directory: 'ComicShanns', unitsPerEm: 1000, ascender: 750, descender: -250, lineHeight: 1.25 },
  9: LIBERATION,
}

const familyOf = (id: number): Family => FAMILIES[id] ?? FAMILIES[5]

export const lineHeightOf = (fontFamily: number): number => familyOf(fontFamily).lineHeight

export function baselineIn(fontFamily: number, fontSize: number, lineHeight: number): number {
  const { unitsPerEm, ascender, descender } = familyOf(fontFamily)
  const em = fontSize / unitsPerEm
  return em * ascender + (lineHeight - em * ascender + em * descender) / 2
}

const opened = new Map<string, readonly Font[]>()

function cutsOf(directory: string): readonly Font[] {
  const known = opened.get(directory)
  if (known) return known
  const folder = join(FONTS, directory)
  const cuts = readdirSync(folder)
    .filter((name) => name.endsWith('.woff2'))
    .sort()
    .map((name) => create(readFileSync(join(folder, name))) as Font)
  opened.set(directory, cuts)
  return cuts
}

function runsOf(text: string, fontFamily: number): { font: Font; text: string }[] {
  const cuts = [...cutsOf(familyOf(fontFamily).directory), ...cutsOf(LIBERATION.directory)]
  const runs: { font: Font; text: string }[] = []
  for (const letter of text) {
    const font = cuts.find((cut) => cut.hasGlyphForCodePoint(letter.codePointAt(0) as number)) ?? cuts[cuts.length - 1]
    const last = runs.at(-1)
    if (last?.font === font) last.text += letter
    else runs.push({ font, text: letter })
  }
  return runs
}

export interface Written {
  width: number
  /** The letters as outlines, from the start of their baseline, y down. */
  ops: Op[]
}

export function written(text: string, fontFamily: number, fontSize: number): Written {
  const ops: Op[] = []
  let at = 0
  for (const run of runsOf(text, fontFamily)) {
    const em = fontSize / run.font.unitsPerEm
    const { glyphs, positions } = run.font.layout(run.text)
    glyphs.forEach((glyph, index) => {
      const { xAdvance, xOffset, yOffset } = positions[index]
      let [px, py] = [0, 0]
      const x = (value: number) => at + (value + xOffset) * em
      const y = (value: number) => -(value + yOffset) * em
      for (const { command, args } of glyph.path.commands) {
        if (command === 'moveTo') ops.push(['M', x(args[0]), y(args[1])])
        else if (command === 'lineTo') ops.push(['L', x(args[0]), y(args[1])])
        else if (command === 'bezierCurveTo') ops.push(['C', x(args[0]), y(args[1]), x(args[2]), y(args[3]), x(args[4]), y(args[5])])
        else if (command === 'quadraticCurveTo') {
          const [cx, cy, ex, ey] = args
          ops.push(['C', x(px + (2 / 3) * (cx - px)), y(py + (2 / 3) * (cy - py)), x(ex + (2 / 3) * (cx - ex)), y(ey + (2 / 3) * (cy - ey)), x(ex), y(ey)])
        } else ops.push(['Z'])
        if (args.length >= 2) [px, py] = args.slice(-2)
      }
      at += xAdvance * em
    })
  }
  return { width: at, ops }
}

export const widthOf = (text: string, fontFamily: number, fontSize: number): number =>
  runsOf(text, fontFamily).reduce((sum, run) => sum + (run.font.layout(run.text).advanceWidth * fontSize) / run.font.unitsPerEm, 0)
