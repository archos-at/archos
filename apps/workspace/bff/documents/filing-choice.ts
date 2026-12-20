import { FILING_CHOICE_METADATA_KEY, REVISION_CHOSEN_AT_KEY, REVISION_LINK_FAILED_KEY } from './filing-choice-key'
import type { Document } from '@/lib/db/schema/documents'
import {
  mailOriginIngestFactsSchema,
  mailThreadIngestFactsSchema,
  type MailOriginIngestFacts,
  type MailThreadIngestFacts,
} from '@/lib/mail-thread/ingest-facts'
import { documentTypeOf, type DocumentTypeTag } from './tag-vocabulary'

const DOCUMENT_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export { FILING_CHOICE_METADATA_KEY } from './filing-choice-key'

export interface FilingChoice {
  documentType: DocumentTypeTag | null
  revisionOfId: string | null
  /** When `revisionOfId` was chosen: a replace upload chooses on a row created long before. */
  chosenAt?: string
  /** The link to `revisionOfId` was tried and did not go through, so the plan's one line asks for it. */
  revisionLinkFailed?: true
  mailThread?: MailThreadIngestFacts
  mailOrigin?: MailOriginIngestFacts
}

type ChosenAtUpload = Partial<{ [K in 'documentType' | 'revisionOfId' | 'mailThread' | 'mailOrigin']: FilingChoice[K] | null }>

export function filingChoiceRecord(choice: ChosenAtUpload, now: Date = new Date()): Record<string, unknown> | null {
  const record: Record<string, unknown> = {}
  if (choice.documentType) record.documentType = choice.documentType
  if (choice.revisionOfId) {
    record.revisionOfId = choice.revisionOfId
    record[REVISION_CHOSEN_AT_KEY] = now.toISOString()
  }
  if (choice.mailThread) record.mailThread = choice.mailThread
  if (choice.mailOrigin) record.mailOrigin = choice.mailOrigin
  return Object.keys(record).length > 0 ? record : null
}

export function storedFilingChoice(row: Pick<Document, 'metadata' | 'contentHash'>): FilingChoice | null {
  const metadata = asRecord(row.metadata)
  const stored = asRecord(metadata?.[FILING_CHOICE_METADATA_KEY])
  if (!metadata || !stored) return null
  if (!row.contentHash || metadata.ingestContentHash !== row.contentHash) return null
  const documentType = typeof stored.documentType === 'string' ? (documentTypeOf([stored.documentType]) ?? null) : null
  const revisionOfId =
    typeof stored.revisionOfId === 'string' && DOCUMENT_ID.test(stored.revisionOfId) ? stored.revisionOfId : null
  const mailThread = mailThreadIngestFactsSchema.safeParse(stored.mailThread)
  const mailOrigin = mailOriginIngestFactsSchema.safeParse(stored.mailOrigin)
  const mail = {
    ...(mailThread.success ? { mailThread: mailThread.data } : {}),
    ...(mailOrigin.success && !mailThread.success ? { mailOrigin: mailOrigin.data } : {}),
  }
  const failed = revisionOfId !== null && typeof stored[REVISION_LINK_FAILED_KEY] === 'string'
  const chosenAt = revisionOfId !== null ? instantOf(stored[REVISION_CHOSEN_AT_KEY]) : null
  return documentType || revisionOfId || Object.keys(mail).length > 0
    ? { documentType, revisionOfId, ...(chosenAt ? { chosenAt } : {}), ...(failed ? { revisionLinkFailed: true as const } : {}), ...mail }
    : null
}

function instantOf(value: unknown): string | null {
  return typeof value === 'string' && !Number.isNaN(Date.parse(value)) ? value : null
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null
}
