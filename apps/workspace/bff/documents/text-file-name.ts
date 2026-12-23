type FileName = string | null | undefined

const TYPES_BY_ENDING = new Map([
  ['md', 'text/markdown'],
  ['txt', 'text/plain'],
  ['csv', 'text/csv'],
])

export const textTypeNamed = (fileName: FileName): string | null => TYPES_BY_ENDING.get(/\.([^.]+)$/.exec(fileName ?? '')?.[1].toLowerCase() ?? '') ?? null

export const isTextFileName = (fileName: FileName): boolean => textTypeNamed(fileName) !== null

export const pageForReader = (fileName: FileName, page: number | null | undefined): number | undefined =>
  page == null || isTextFileName(fileName) ? undefined : page
