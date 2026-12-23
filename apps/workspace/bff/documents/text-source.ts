import { surfaceOf } from './file-surface'
import { markdownInWords } from '../text/markdown-words'
import { mimeTypeForFileName } from '@/shared/config/file-upload'

type FileName = string | null | undefined

const typeNamed = (fileName: FileName): string => mimeTypeForFileName(fileName ?? '')

export const isTextFileName = (fileName: FileName): boolean =>
  surfaceOf({ filename: fileName, contentType: typeNamed(fileName) }).kind === 'text'

export const pageForReader = (fileName: FileName, page: number | null | undefined): number | undefined =>
  page == null || isTextFileName(fileName) ? undefined : page

export const passageInWords = (fileName: FileName, passage: string): string =>
  typeNamed(fileName) === 'text/markdown' ? markdownInWords(passage) || passage : passage

export const passageForReader = (fileName: FileName, { text, page }: { text: string; page: number | null }): { text: string; page: number | null } => ({
  text: passageInWords(fileName, text),
  page: pageForReader(fileName, page) ?? null,
})
