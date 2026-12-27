import type { Translator } from '@/i18n'
import type { AddDocumentResult } from '@/lib/base-knowledge/platform/document-add-wire'

const KNOWN_CODES = ['EDITION_EXISTS', 'HOST_NOT_ON_SOURCE', 'EGRESS_REFUSED', 'NOT_A_PDF', 'NOT_PRINTED'] as const

export interface DocumentToAdd {
  work: { workKey: string } | { title: string; designation: string | null; kind: string }
  label: string
  inForceFrom: string
  url: string
  upload: { file: File; titleText: string } | null
}

function requestOf({ work, label, inForceFrom, url, upload }: DocumentToAdd): [string, RequestInit] {
  if (!upload) {
    const body = JSON.stringify({ url, work, label, inForceFrom: inForceFrom || null })
    return ['documents', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body }]
  }
  const form = new FormData()
  form.set('file', upload.file)
  form.set('work', JSON.stringify(work))
  form.set('label', label)
  form.set('inForceFrom', inForceFrom)
  form.set('publishedAt', url)
  form.set('titleText', upload.titleText)
  return ['documents/upload', { method: 'POST', body: form }]
}

export async function addDocument(countryId: string, document: DocumentToAdd, t: Translator): Promise<{ added: AddDocumentResult } | { refused: string }> {
  const [path, init] = requestOf(document)
  const response = await fetch(`/api/platform/knowledge/countries/${countryId}/${path}`, init).catch(() => null)
  const body: unknown = await response?.json().catch(() => null)
  if (response?.ok && body) return { added: body as AddDocumentResult }
  const problem = (body ?? {}) as { code?: string; detail?: string; error?: string }
  const code = KNOWN_CODES.find((one) => one === problem.code)
  return { refused: code ? t(`countryPages.addDocument.errors.${code}`) : (problem.detail ?? problem.error ?? t('countryPages.addDocument.errors.failed')) }
}
