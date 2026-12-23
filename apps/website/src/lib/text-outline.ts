import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { create } from 'fontkit'

const font = create(readFileSync(resolve('src/styles/brand/fonts/Switzer-Semibold.woff2')))
const em = (size: number): number => size / font.unitsPerEm

export const widthOf = (text: string, size: number): number => font.layout(text).advanceWidth * em(size)

export function outlined(text: string, size: number, x: number, y: number, kind: string): string {
  const { glyphs, positions } = font.layout(text)
  let pen = 0
  const shapes = glyphs.map((glyph, i) => {
    const at = pen
    pen += positions[i].xAdvance
    return `<path transform="translate(${x + at * em(size)} ${y}) scale(${em(size)} ${-em(size)})" d="${glyph.path.toSVG()}"/>`
  })
  return `<g class="${kind}">${shapes.join('')}</g>`
}

export function wrapped(text: string, size: number, width: number): string[] {
  return text.split('\n').flatMap((line) =>
    line.split(' ').reduce<string[]>((lines, word) => {
      const longer = [...lines.slice(-1), word].join(' ')
      return widthOf(longer, size) <= width ? [...lines.slice(0, -1), longer] : [...lines, word]
    }, []))
}
