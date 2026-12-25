export interface Typeface {
  readonly family: string
  /** The start of its files' names in this folder. */
  readonly file: string
  readonly headingWeight: 400 | 600
  readonly officeFallback: string
  readonly generic: 'serif' | 'sans-serif'
}

/** Open-licence faces a look can name by family alone; the server adds the files. */
export const TYPEFACES = [
  { family: 'Archivo', file: 'Archivo', headingWeight: 600, officeFallback: 'Arial', generic: 'sans-serif' },
  { family: 'IBM Plex Sans', file: 'IBMPlexSans', headingWeight: 600, officeFallback: 'Calibri', generic: 'sans-serif' },
  { family: 'Source Serif 4', file: 'SourceSerif4', headingWeight: 400, officeFallback: 'Georgia', generic: 'serif' },
  { family: 'EB Garamond', file: 'EBGaramond', headingWeight: 400, officeFallback: 'Garamond', generic: 'serif' },
] as const satisfies readonly Typeface[]

export type TypefaceFamily = (typeof TYPEFACES)[number]['family']

export const typefaceOf = (family: string): Typeface | undefined =>
  TYPEFACES.find((typeface) => typeface.family === family)

const FILE_NAMES = { '400': 'Regular.ttf', '400italic': 'Italic.ttf', '600': 'Semibold.ttf' } as const

export const TYPEFACE_FILE_NAMES: readonly string[] = Object.values(FILE_NAMES)

export const bundledFontPath = (typeface: Typeface, name: string): string => `fonts/${typeface.file}-${name}`

/** The files a look holds once it is saved with this typeface, by weight. */
export const bundledFontFiles = (typeface: Typeface): Record<string, string> =>
  Object.fromEntries(Object.entries(FILE_NAMES).map(([key, name]) => [key, bundledFontPath(typeface, name)]))
