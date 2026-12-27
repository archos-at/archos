/** What stands on the screen, saved or not. */
export interface TypedPage {
  readonly title?: string
  readonly text?: string
}

export interface OpenPageWriting {
  readonly flush: () => Promise<void>
  readonly refresh?: () => Promise<void>
  readonly typed?: () => TypedPage
  readonly named?: (title: string) => void
  /** The title the server had when it was asked at that time. */
  readonly titleRead?: (title: string, askedAt: number) => void
}

const open = new Map<string, Set<OpenPageWriting>>()

const writingsOf = (documentId: string): OpenPageWriting[] => [...(open.get(documentId) ?? [])]

export function pageOpened(documentId: string, writing: OpenPageWriting): () => void {
  const writings = open.get(documentId) ?? new Set()
  open.set(documentId, writings.add(writing))
  return () => {
    writings.delete(writing)
    if (writings.size === 0 && open.get(documentId) === writings) open.delete(documentId)
  }
}

export const typedTextSaved = async (documentId: string): Promise<void> => void (await Promise.all(writingsOf(documentId).map(({ flush }) => flush())))

export const openPageRefreshed = async (documentId: string): Promise<void> => void (await Promise.all(writingsOf(documentId).map(async ({ refresh }) => refresh?.())))

export const openPageNamed = (documentId: string, title: string): void => writingsOf(documentId).forEach(({ named }) => named?.(title))

export const openPageRead = (documentId: string, title: string, askedAt: number): void => writingsOf(documentId).forEach(({ titleRead }) => titleRead?.(title, askedAt))

export const typedOn = (documentId: string): TypedPage => Object.assign({}, ...writingsOf(documentId).map(({ typed }) => typed?.()))
