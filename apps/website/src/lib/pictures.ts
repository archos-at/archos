import type { IconName } from './picture-icons'

export const CROPS = {
  wide: '(min-width: 1280px)',
  middle: '(min-width: 768px) and (max-width: 1279px)',
  narrow: '(max-width: 767px)',
} as const

export type Crop = keyof typeof CROPS
export type Size = readonly [width: number, height: number]

/** Each picture's size in the product's own pixels, so its words are the size they have in the product. */
export const PICTURES = {
  revision: { wide: [1280, 730], middle: [900, 640], narrow: [380, 668] },
  notes: { wide: [1200, 480], middle: [900, 480], narrow: [380, 656] },
  sources: { wide: [1200, 372], middle: [900, 420], narrow: [380, 560] },
  clearance: { wide: [1200, 330], middle: [900, 350], narrow: [380, 470] },
  model: { wide: [1200, 330], middle: [900, 380], narrow: [380, 470] },
} as const satisfies Record<string, Record<Crop, Size>>

export type PictureName = keyof typeof PICTURES

export type Shelf = 'project' | 'law' | 'office'

export interface PictureSource {
  shelf: Shelf
  title: string
  page: string
  quote: string
  mail?: boolean
}

export const sourceIcon = ({ shelf, mail }: Pick<PictureSource, 'shelf' | 'mail'>): IconName =>
  mail ? 'mail' : ({ project: 'file-text', law: 'scale', office: 'archive' } as const)[shelf]
