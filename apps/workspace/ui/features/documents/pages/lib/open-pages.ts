export interface OpenPageWriting {
  readonly flush: () => Promise<void>
  readonly refresh: () => Promise<void>
}

const open = new Map<string, OpenPageWriting>()

export function pageOpened(documentId: string, writing: OpenPageWriting): () => void {
  open.set(documentId, writing)
  return () => {
    if (open.get(documentId) === writing) open.delete(documentId)
  }
}

export const typedTextSaved = async (documentId: string): Promise<void> => open.get(documentId)?.flush()

export const openPageRefreshed = async (documentId: string): Promise<void> => open.get(documentId)?.refresh()
