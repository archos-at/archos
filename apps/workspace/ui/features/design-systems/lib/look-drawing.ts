import type { CSSProperties } from 'react'
import type { ColorSlot, DesignJson, FaceSlot } from '@/adapters/api/design-systems-client'
import { ROUND_CORNER, languageOf } from '@/shared/document-design/compiler/language.mjs'
import { typefaceOf, type TypefaceFamily } from '@/shared/typefaces'
import { uprightWeights } from './design-language'
import { BUNDLED_FONTS } from './bundled-fonts'

const POINTS_PER_MM = 72 / 25.4
const SHEETS: Readonly<Record<string, readonly [number, number]>> = {
  A4: [595, 842],
  A3: [842, 1191],
  Letter: [612, 792],
}
const APP_FACES: Readonly<Record<string, string>> = {
  'General Sans': 'var(--font-body)',
}
const SLIDE_MARGIN = { top: 16, side: 16, bottom: 16 }
const HEX = /^#[0-9a-fA-F]{6}$/

export type PrintSize = 'title' | 'heading' | 'subheading' | 'body' | 'figure' | 'small' | 'footer'
export type SlideSize = 'cover' | 'section' | 'title' | 'body' | 'small'

/** A length in points of the drawn sheet, whose own width `sheetScale` sets. */
export const pt = (points: number): string => `calc(${points} * var(--pt))`

export const sheetScale = (widthInPoints: number): CSSProperties =>
  ({ '--pt': `calc(100cqw / ${widthInPoints})` }) as CSSProperties

export interface LookDrawing {
  readonly name: string
  readonly color: (slot: string) => string | undefined
  readonly series: readonly string[]
  readonly title: CSSProperties
  readonly figure: CSSProperties
  readonly corner: string
  readonly tables: string
  readonly face: (slot: 'heading' | 'body') => CSSProperties
  readonly print: (size: PrintSize) => CSSProperties
  readonly slide: (size: SlideSize) => CSSProperties
  readonly page: { readonly width: number; readonly height: number; readonly margin: CSSProperties; readonly side: number }
  readonly slideMargin: CSSProperties
}

/** The CSS family a face is drawn in here: its own where the browser has it, else what a file falls back to. */
export function faceFamily(family: string, officeFallback?: string): string {
  const bundled = typefaceOf(family)
  const drawn = bundled ? BUNDLED_FONTS[bundled.family as TypefaceFamily] : (APP_FACES[family] ?? `"${family}"`)
  const fallback = officeFallback ?? bundled?.officeFallback
  return [drawn, ...(fallback ? [`"${fallback}"`] : []), bundled?.generic ?? 'sans-serif'].join(', ')
}

/** Whether these pages can draw the family without the reader having it installed. */
export const drawsFamily = (family: string): boolean => family in APP_FACES || typefaceOf(family) !== undefined

export function lookDrawing(design: DesignJson): LookDrawing {
  const hex = (value: string | undefined) => (value && HEX.test(value) ? value : undefined)
  const color = (slot: string) => hex((design.color[slot] as ColorSlot | undefined)?.value)
  const type = design.type as Record<string, unknown>
  const faces = type as Record<string, FaceSlot>
  const print = type.print as Record<PrintSize, { size: number; leading: number }>
  const slide = type.slide as Record<SlideSize, number>
  const page = design.page as { size: string; margin: { top: number; side: number; bottom: number } }
  const slideMargin = (design.slide as { margin: Record<'top' | 'side' | 'bottom', number> } | undefined)?.margin ?? SLIDE_MARGIN
  const [width, height] = SHEETS[page.size] ?? SHEETS.A4
  const language = languageOf(design)
  const { family, officeFallback, weight } = faces.heading
  const heaviest = Math.max(weight, ...uprightWeights(faces.heading))
  const heading = { fontFamily: faceFamily(family, officeFallback), fontWeight: weight }
  const mm = (value: number) => value * POINTS_PER_MM
  return {
    name: design.name,
    color,
    series: ((design.color.series ?? []) as ColorSlot[]).flatMap((entry) => hex(entry.value) ?? []),
    title: { ...heading, fontWeight: language.titles === 'strong' ? heaviest : weight, color: color(language.accent === 'titles' ? 'accent' : 'ink') },
    figure: { ...heading, color: color(language.accent === 'figures' ? 'accent' : 'ink') },
    corner: language.corners === 'round' ? pt(mm(ROUND_CORNER)) : '0',
    tables: language.tables,
    face: (slot) => ({ fontFamily: faceFamily(faces[slot].family, faces[slot].officeFallback), fontWeight: faces[slot].weight }),
    print: (size) => ({ fontSize: pt(print[size].size), lineHeight: print[size].leading }),
    slide: (size) => ({ fontSize: pt(slide[size]), lineHeight: 1.2 }),
    page: {
      width,
      height,
      side: mm(page.margin.side),
      margin: {
        paddingTop: pt(mm(page.margin.top)),
        paddingInline: pt(mm(page.margin.side)),
        paddingBottom: pt(mm(page.margin.bottom)),
      },
    },
    slideMargin: {
      paddingTop: pt(mm(slideMargin.top)),
      paddingInline: pt(mm(slideMargin.side)),
      paddingBottom: pt(mm(slideMargin.bottom)),
    },
  }
}
