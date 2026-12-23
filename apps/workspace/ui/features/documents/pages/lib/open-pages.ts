export interface OpenPageWriting {
  readonly flush: () => Promise<void>
  readonly refresh?: () => Promise<void>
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
