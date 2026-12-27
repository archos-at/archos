import type { CSSProperties } from 'react'
import type { ColorSlot, DesignJson, FaceSlot } from '@/adapters/api/design-systems-client'
import { TEXT_CONTRAST, contrast, readable } from '@/shared/document-design/compiler/color.mjs'
import { ROUND_CORNER_MM, languageOf, logoPlace } from '@/shared/document-design/compiler/language.mjs'
import { PAGE_SIZES } from '@/shared/document-design/compiler/slots.mjs'
import { typefaceOf, type TypefaceFamily } from '@/shared/typefaces'
import { uprightWeights } from './design-language'
import { BUNDLED_FONTS } from './bundled-fonts'

const POINTS_PER_MM = 72 / 25.4
const SHEETS: Readonly<Record<string, readonly number[]>> = PAGE_SIZES
const APP_FACES: Readonly<Record<string, string>> = {
  'General Sans': 'var(--font-body)',
}
const SLIDE_MARGIN = { top: 11.43, side: 15.24, bottom: 11.43 }
const SEEN_ON_PAPER = 1.5
const HEX = /^#[0-9a-fA-F]{6}$/

export type PrintSize = 'title' | 'heading' | 'subheading' | 'body' | 'figure' | 'small' | 'footer'
export type SlideSize = 'cover' | 'section' | 'title' | 'body' | 'small'

/** A length in points of the drawn sheet, whose own width `sheetScale` sets. */
export const pt = (points: number): string => `calc(${points} * var(--pt))`

export const sheetScale = (widthInPoints: number): CSSProperties =>
  ({ '--pt': `calc(100cqw / ${widthInPoints})` }) as CSSProperties

export interface LogoDrawing {
  readonly edge: string
  readonly side: string
  readonly number: string
  readonly onPage: LogoBox
  readonly onSlide: LogoBox
}

export interface LogoBox {
  readonly inset: number
  readonly width: number
  readonly height: number
}

export interface LookDrawing {
  readonly name: string
  readonly color: (slot: string) => string | undefined
  readonly title: CSSProperties
  readonly figure: CSSProperties
  readonly finding: { readonly ground: CSSProperties; readonly word: CSSProperties }
  readonly corner: string
  readonly centred: boolean
  readonly tables: string
  readonly tableHead: CSSProperties
  /** Whether a rule closes the head: always, unless its own ground does. */
  readonly headRule: boolean
  readonly bars: { readonly mark: string | undefined; readonly rest: string | undefined }
  readonly figureBand: boolean
  readonly logo: LogoDrawing
  readonly face: (slot: 'heading' | 'body') => CSSProperties
  readonly print: (size: PrintSize) => CSSProperties
  readonly slide: (size: SlideSize) => CSSProperties
  readonly page: { readonly width: number; readonly height: number; readonly margin: CSSProperties; readonly side: number }
  readonly slideMargin: CSSProperties
  readonly pageFoot: number
  readonly slideSide: number
  readonly slideBottom: number
}

/** The CSS family a face is drawn in here: its own where the browser has it, else what a file falls back to. */
export function faceFamily(family: string, officeFallback?: string): string {
  const bundled = typefaceOf(family)
  const drawn = bundled ? BUNDLED_FONTS[bundled.family as TypefaceFamily] : (APP_FACES[family] ?? `"${family}"`)
  const fallback = officeFallback ?? bundled?.officeFallback
  return [drawn, ...(fallback ? [`"${fallback}"`] : []), bundled?.generic ?? 'sans-serif'].join(', ')
}

export const drawsFamily = (family: string): boolean => family in APP_FACES || typefaceOf(family) !== undefined

function textOn(ground: string, tones: readonly string[]): string {
  const best = tones.reduce((a, b) => (contrast(b, ground) > contrast(a, ground) ? b : a))
  return contrast(best, ground) >= TEXT_CONTRAST ? best : readable(best, [ground])
}

export function lookDrawing(design: DesignJson): LookDrawing {
  const hex = (value: string | undefined) => (value && HEX.test(value) ? value : undefined)
  const color = (slot: string) => hex((design.color[slot] as ColorSlot | undefined)?.value)
  const type = design.type as Record<string, unknown>
  const faces = type as Record<string, FaceSlot>
  const print = type.print as Record<PrintSize, { size: number; leading: number }>
  const slide = type.slide as Record<SlideSize, number>
  const page = design.page as { size: string; margin: { top: number; side: number; bottom: number } }
  const slideMargin = (design.slide as { margin: Record<'top' | 'side' | 'bottom', number> } | undefined)?.margin ?? SLIDE_MARGIN
  const [width, height] = (SHEETS[page.size] ?? SHEETS.A4).map((side) => side * POINTS_PER_MM)
  const language = languageOf(design)
  const { family, officeFallback, weight } = faces.heading
  const heaviest = Math.max(weight, ...uprightWeights(faces.heading))
  const heading = { fontFamily: faceFamily(family, officeFallback), fontWeight: weight }
  const mm = (value: number) => value * POINTS_PER_MM
  const [accent, ink, paper, band] = [color('accent'), color('ink'), color('paper'), color('band')]
  const legible = accent && paper && band ? readable(accent, [paper, band]) : accent
  const place = logoPlace(language)
  const edge = place.edge as 'top' | 'bottom'
  const pageLogo = Math.min(10, page.margin[edge] * 0.5)
  const marksFindings = language.accent === 'findings'
  return {
    name: design.name,
    color,
    title: { ...heading, fontWeight: language.titles === 'strong' ? heaviest : weight, color: language.accent === 'titles' ? legible : ink, textAlign: language.align === 'center' ? 'center' : undefined },
    figure: { ...heading, color: language.accent === 'figures' ? legible : ink },
    finding: {
      ground: { backgroundColor: color('band') },
      word: { fontWeight: heaviest, color: marksFindings ? legible : ink },
    },
    corner: language.corners === 'round' ? pt(mm(ROUND_CORNER_MM)) : '0',
    centred: language.align === 'center',
    tables: language.tables,
    tableHead: language.tables === 'head' ? { backgroundColor: accent, color: accent && ink && paper ? textOn(accent, [paper, ink]) : ink } : { color: color('muted') },
    headRule: language.tables !== 'head' || !accent || !paper || contrast(accent, paper) < SEEN_ON_PAPER,
    bars: marksFindings
      ? { mark: accent, rest: hex(((design.color.series ?? []) as ColorSlot[])[0]?.value) }
      : { mark: ink, rest: color('lineStrong') },
    figureBand: language.figures === 'band',
    logo: {
      ...place,
      onPage: { inset: mm((page.margin[edge] - pageLogo) / 2), width: mm(45), height: mm(pageLogo) },
      onSlide: edge === 'top' ? { inset: mm(Math.max(5, (slideMargin.top - 7.6) / 2)), width: mm(40), height: mm(7.6) } : { inset: mm(slideMargin.bottom - 6.4), width: mm(40), height: mm(6.4) },
    },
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
    pageFoot: mm(page.margin.bottom / 2) - print.footer.size * 0.65,
    slideSide: mm(slideMargin.side),
    slideBottom: mm(slideMargin.bottom),
    slideMargin: {
      paddingTop: pt(mm(slideMargin.top)),
      paddingInline: pt(mm(slideMargin.side)),
      paddingBottom: pt(mm(slideMargin.bottom)),
    },
  }
}
