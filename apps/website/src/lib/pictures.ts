export const CROPS = {
  wide: '(min-width: 1104px)',
  middle: '(min-width: 768px) and (max-width: 1103px)',
  narrow: '(max-width: 767px)',
} as const

export type Crop = keyof typeof CROPS
export type Size = readonly [width: number, height: number]

/** Each picture's size in the product's own pixels, so its words are the size they have in the product. */
export const PICTURES = {
  notes: { wide: [1200, 480], middle: [900, 480], narrow: [380, 656] },
} as const satisfies Record<string, Record<Crop, Size>>

export type PictureName = keyof typeof PICTURES
