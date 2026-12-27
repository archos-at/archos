import type { DesignJson } from '@/adapters/api/design-systems-client'

interface Sizes {
  print: Record<string, { size: number; leading: number }>
  slide: Record<string, number>
}

const STEPS = {
  small: { print: 18, title: 22, section: 26, cover: 30 },
  medium: { print: 22, title: 26, section: 32, cover: 36 },
  large: { print: 28, title: 32, section: 40, cover: 46 },
} as const

export type TitleSize = keyof typeof STEPS
export const TITLE_SIZES = Object.keys(STEPS) as TitleSize[]

const sizesOf = (design: DesignJson): Sizes => design.type as unknown as Sizes

/** The step the look's titles are nearest to; a chat may have set a size between two. */
export function titleSizeOf(design: DesignJson): TitleSize {
  const { size } = sizesOf(design).print.title
  const away = (step: TitleSize): number => Math.abs(STEPS[step].print - size)
  return TITLE_SIZES.reduce((nearest, step) => (away(step) < away(nearest) ? step : nearest))
}

/** Titles of pages and slides in one step; back at the saved step they take their saved sizes again. */
export function withTitleSize(design: DesignJson, step: TitleSize, saved: DesignJson): DesignJson {
  const next = structuredClone(design)
  const [now, was] = [sizesOf(next), sizesOf(saved)]
  const back = titleSizeOf(saved) === step
  const { print, ...slide } = STEPS[step]
  now.print.title.size = back ? was.print.title.size : print
  for (const [slot, size] of Object.entries(slide)) now.slide[slot] = back ? was.slide[slot] : size
  return next
}
