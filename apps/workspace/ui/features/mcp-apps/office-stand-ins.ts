import type { CorpusFileCandidate } from '@/features/knowledge/lib/resolve-corpus-file'

/** What a drawn card offers inside the office and a view cannot: the composer, the PDF viewer and the corpus it opens. */
export const AskAboutChip = (): null => null
export const PdfViewerDialog = (): null => null

const NO_FILES: CorpusFileCandidate[] = []
export const useCorpusFiles = (): CorpusFileCandidate[] => NO_FILES
