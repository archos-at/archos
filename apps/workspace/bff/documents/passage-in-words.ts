import { markdownInWords } from '../text/markdown-words'
import { pageForReader, textTypeNamed } from './text-file-name'

type FileName = string | null | undefined

export const passageInWords = (fileName: FileName, passage: string): string =>
  textTypeNamed(fileName) === 'text/markdown' ? markdownInWords(passage) || passage : passage

export const passageForReader = (fileName: FileName, { text, page }: { text: string; page: number | null }): { text: string; page: number | null } => ({
  text: passageInWords(fileName, text),
  page: pageForReader(fileName, page) ?? null,
})
