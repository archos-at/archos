export const documentFileUrl = (documentId: string): string =>
  `/api/documents/${encodeURIComponent(documentId)}/file`

export const documentViewUrl = (documentId: string): string =>
  `/api/documents/${encodeURIComponent(documentId)}/view`
