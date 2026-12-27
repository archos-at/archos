import 'server-only'
import { announceIngestStarted } from '../analytics/ingest-events'
import { isBcfFilename, isIfcFilename } from '../bim/types'
import { isFiledUnread } from '@/shared/config/project-formats'
import { heldAmong, copyMarkForIngest } from '../base-knowledge/text-guard'
import { ingestAllowanceSpent } from '../budgets/ingest-allowance'
import { projectFactsForIngest } from '../cross-project/project-facts-mirror'
import { withTenant } from '../db/tenant-context'
import { FILING_CHOICE_METADATA_KEY } from '../documents/filing-choice-key'
import { storedFilingChoice } from '../documents/filing-choice'
import { personFactsOf } from '../documents/person-facts'
import { resolveDocumentFolderPath } from '../documents/folder-path'
import { markDocumentProcessing, setDocumentBackgroundJob } from '../documents/repository/mutations'
import { markDocumentIngestFailed, markDocumentWithoutFile } from '../documents/repository/failing'
import { listDeclarableDocuments, stampDeclarations, type DeclarableDocument } from '../documents/repository/ingest-state'
import { agentProvenance } from '../documents/version-ingest'
import { findPublishedVersion } from '../documents/version-repository'
import { enqueueJob } from '../jobs-queue/enqueue'
import { findOpenJobId } from '../jobs-queue/repository'
import type { BimExtractPayload } from '../jobs-queue/types'
import { filesScreeningFor } from '../upload-screening/service'
import { fileOf } from '../documents/file-of'
import { EMPTY_PAGE_HASH } from '../pages/empty-page'
import { isPage } from '../pages/page-document'
import type {
  FilesAgentAuthorship,
  FilesDeclaredAs,
  FilesDocument,
  FilesFacts,
  FilesPriority,
  FilesProject,
  FilesRefused,
  FilesScreening,
  FilesWanted,
} from '../files-contract/types.generated'
import { applyFilesStates } from './changes'
import { files, FilesRefusal } from './client'
import type { ReadingFailure } from '../documents/reading-failure'
import { DECLARED_AT_KEY, DECLARED_FILE_KEY, DECLARED_HASH_KEY, DECLARED_ROUND_KEY, declaredRoundOf, metadataOf } from './state-mapping'

export interface Declaring {
  readAgain?: boolean
  priority?: FilesPriority
  spentAllowanceKeepsTheReading?: boolean
}

const READ_ON_DECLARING: ReadonlySet<string> = new Set(['uploaded', 'failed', 'cancelled', 'stored'])
const DECLARED_AT_ONCE = 200
const FAILED_AS: Partial<Record<FilesRefused['error'], ReadingFailure>> = { no_such_file: 'bytes_missing', bad_request: 'refused' }
const CONTROL_CHARACTER = /\p{Cc}/gu
const NOBODY_APPROVED: FilesAgentAuthorship = { approved_by: null, approved_at: null, producer: null }

interface Planned {
  row: DeclarableDocument
  wanted: FilesWanted
  file: string
  judgedHash: string | null
  round: number
}

function mayBeIndexed(row: DeclarableDocument): boolean {
  return row.document.authoredBy === 'user' || row.publishedFileId !== null
}

function wantedOf(row: DeclarableDocument, textHeld: boolean, declaring: Declaring): FilesWanted {
  const { document } = row
  const kept =
    document.lifecycle === 'archived' ||
    row.inTheBin ||
    isBcfFilename(document.filename) ||
    isFiledUnread(document.filename) ||
    !mayBeIndexed(row) ||
    document.contentHash === EMPTY_PAGE_HASH ||
    textHeld ||
    (document.status === 'cancelled' && !declaring.readAgain)
  return kept ? 'kept' : 'searchable'
}

function planOf(row: DeclarableDocument, textHeld: boolean, declaring: Declaring): Planned | 'extract' | 'no file' | null {
  const { document } = row
  if (document.status === 'quarantined') return null
  const wanted = wantedOf(row, textHeld, declaring)
  const ifc = isIfcFilename(document.filename)
  const extract = ifc && wanted === 'searchable' && (declaring.readAgain || document.status === 'uploaded' || row.digestFileId === null)
  if (extract) return document.fileId ? 'extract' : 'no file'
  const agentFile = document.authoredBy === 'user' ? null : row.publishedFileId
  const file = (ifc ? row.digestFileId : null) ?? agentFile ?? document.fileId
  if (!file) return 'no file'
  const judgedHash = agentFile ? row.publishedContentHash : document.contentHash
  const round = declaredRoundOf(document) + (declaring.readAgain && wanted === 'searchable' ? 1 : 0)
  return { row, wanted, file, judgedHash, round }
}

async function releasedSha256Of(organizationId: string, plan: Planned): Promise<string | null> {
  const { document } = plan.row
  if (!document.contentHash || document.screeningReleasedHash !== document.contentHash) return null
  if (plan.file === document.fileId) return document.contentHash.replace(/^sha256:/, '')
  return (await files.file(organizationId, plan.file))?.sha256 ?? null
}

function readsOnDeclaring(planned: Planned, declaring: Declaring): boolean {
  return planned.wanted === 'searchable' && (declaring.readAgain === true || READ_ON_DECLARING.has(planned.row.document.status))
}

function filedMail(metadata: Record<string, unknown>): boolean {
  const choice = metadata[FILING_CHOICE_METADATA_KEY]
  return Boolean(choice && typeof choice === 'object' && ('mailThread' in choice || 'mailOrigin' in choice))
}

async function factsOf(organizationId: string, planned: Planned, projects: Map<string, Promise<FilesProject | null>>): Promise<FilesFacts> {
  const { document } = planned.row
  const person = personFactsOf(document)
  const facts: FilesFacts = {
    added: document.createdAt.toISOString(),
    filed_mail: filedMail(metadataOf(document)),
    superseded: person.supersededBy !== null,
  }
  if (person.tags) facts.tags = person.tags
  if (person.topics) facts.topics = person.topics
  const filed = storedFilingChoice(document)
  if (filed?.documentType) facts.type_tag = filed.documentType
  if (filed?.mailThread) facts.mail_thread = filed.mailThread
  if (filed?.mailOrigin) facts.mail_origin = filed.mailOrigin
  if (document.scope === 'office_shelf') {
    const mark = await copyMarkForIngest(organizationId, document.id)
    if (mark) {
      facts.licence = mark.licenceClass
      facts.quote_limit = mark.quoteMaxChars
      facts.ai_processing_attested = mark.aiProcessingAttested
      facts.edition = mark.editionId
    }
  }
  if (document.projectId) {
    const projectId = document.projectId
    if (!projects.has(projectId)) projects.set(projectId, projectFactsForIngest(projectId, organizationId))
    facts.project = (await projects.get(projectId)) ?? null
  }
  const authorship = await agentAuthorshipOf(organizationId, planned.row)
  if (authorship) facts.written_by_agent = authorship
  return facts
}

async function agentAuthorshipOf(organizationId: string, { document, publishedFileId, publishedByAgent }: DeclarableDocument): Promise<FilesAgentAuthorship | null> {
  const page = isPage(document)
  const byAgent = page ? publishedByAgent : document.authoredBy !== 'user' && publishedFileId !== null
  const version = byAgent ? await findPublishedVersion(document.id, organizationId) : null
  if (!version) return null
  return page && !version.approvedBy ? NOBODY_APPROVED : agentProvenance(organizationId, document, version)
}

async function startExtraction(organizationId: string, row: DeclarableDocument, fileId: string, priority: FilesPriority): Promise<void> {
  const { document } = row
  await markDocumentProcessing(document.id, organizationId)
  await withTenant({ organizationId }, async () => {
    const matching = { documentId: document.id, fileId }
    const open = await findOpenJobId({ kind: 'bim_extract', organizationId, matching })
    const payload: BimExtractPayload = { projectId: document.projectId, documentId: document.id, filename: document.filename, fileId, priority }
    const jobId = open ?? (await enqueueJob({ kind: 'bim_extract', organizationId, payload })).jobId
    await setDocumentBackgroundJob(document.id, organizationId, jobId)
  })
}

async function failAll(organizationId: string, planned: readonly Planned[], reason: ReadingFailure): Promise<void> {
  await Promise.all(planned.map(({ row }) => markDocumentIngestFailed(row.document.id, organizationId, reason, 'declaration')))
}

async function sent(organizationId: string, declared: FilesDeclaredAs[]): Promise<FilesDocument[]> {
  try {
    return await files.declareMany(organizationId, declared)
  } catch (error) {
    if (!(error instanceof FilesRefusal)) throw error
  }
  const answered: FilesDocument[] = []
  for (const one of declared) {
    try {
      answered.push(await files.declare(organizationId, one.id, one))
    } catch (error) {
      if (!(error instanceof FilesRefusal)) throw error
      const failure = FAILED_AS[error.refused.error]
      if (!failure) throw error
      if (failure === 'refused') console.error(`[files] declaring document ${one.id} was refused as a bad request: ${error.refused.message}`)
      await markDocumentIngestFailed(one.id, organizationId, failure, 'declaration')
    }
  }
  return answered
}

async function textHeldAmong(organizationId: string, rows: readonly DeclarableDocument[]): Promise<Set<string>> {
  return heldAmong(organizationId, rows.filter((row) => row.document.scope === 'office_shelf').map((row) => row.document.id))
}

export type ReadAgainWay = 'reads' | 'quarantined' | 'no_file' | 'kept'

export interface ReadAgainPlan {
  status: string
  way: ReadAgainWay
}

const READING_AGAIN: Declaring = { readAgain: true }

function readAgainWayOf(plan: ReturnType<typeof planOf>): ReadAgainWay {
  if (plan === null) return 'quarantined'
  if (plan === 'no file') return 'no_file'
  return plan === 'extract' || readsOnDeclaring(plan, READING_AGAIN) ? 'reads' : 'kept'
}

export async function readAgainPlans(organizationId: string, documentIds: readonly string[]): Promise<Map<string, ReadAgainPlan>> {
  const rows = await listDeclarableDocuments(organizationId, [...new Set(documentIds)])
  const textHeld = await textHeldAmong(organizationId, rows)
  return new Map(
    rows.map((row) => [row.document.id, { status: row.document.status, way: readAgainWayOf(planOf(row, textHeld.has(row.document.id), READING_AGAIN)) }])
  )
}

export async function declareDocuments(
  organizationId: string,
  documentIds: readonly string[],
  declaring: Declaring = {}
): Promise<FilesDocument[]> {
  const priority = declaring.priority ?? 'normal'
  const rows = await listDeclarableDocuments(organizationId, [...new Set(documentIds)])
  const textHeld = await textHeldAmong(organizationId, rows)

  let spent: Promise<boolean> | undefined
  const allowanceSpent = () => (spent ??= ingestAllowanceSpent(organizationId))
  const keepsItsReading = (row: DeclarableDocument) => declaring.spentAllowanceKeepsTheReading === true && row.document.status === 'completed'

  let planned: Planned[] = []
  for (const row of rows) {
    const plan = planOf(row, textHeld.has(row.document.id), declaring)
    if (plan === 'extract') {
      if (!(keepsItsReading(row) && (await allowanceSpent()))) await startExtraction(organizationId, row, fileOf(row.document), priority)
    } else if (plan === 'no file') {
      await markDocumentWithoutFile(row.document.id, organizationId, 'declaration')
    } else if (plan) planned.push(plan)
  }

  let reading = planned.filter((plan) => readsOnDeclaring(plan, declaring))
  if (reading.length > 0 && (await allowanceSpent())) {
    await failAll(organizationId, reading.filter((plan) => !keepsItsReading(plan.row)), 'allowance_spent')
    planned = planned.filter((plan) => !reading.includes(plan))
    reading = []
  }
  if (planned.length === 0) return []

  let screening: FilesScreening[]
  try {
    screening = await Promise.all(planned.map(async (plan) => filesScreeningFor(organizationId, await releasedSha256Of(organizationId, plan))))
  } catch (error) {
    await failAll(organizationId, reading, 'dispatch_failed')
    throw error
  }

  const projects = new Map<string, Promise<FilesProject | null>>()
  const declared: FilesDeclaredAs[] = await Promise.all(
    planned.map(async (plan, index) => ({
      id: plan.row.document.id,
      file: plan.file,
      scope: plan.row.document.collectionName,
      name: plan.row.document.filename.replace(CONTROL_CHARACTER, ''),
      folder: (await resolveDocumentFolderPath(plan.row.document, organizationId)) ?? '',
      wanted: plan.wanted,
      round: plan.round,
      reading: {
        priority,
        facts: await factsOf(organizationId, plan, projects),
        screening: screening[index],
      },
    }))
  )

  const declaredAt = new Date().toISOString()
  const attempts = await stampDeclarations(
    organizationId,
    planned.map((plan) => {
      const reads = reading.includes(plan)
      return {
        documentId: plan.row.document.id,
        metadata: {
          [DECLARED_FILE_KEY]: plan.file,
          [DECLARED_ROUND_KEY]: plan.round,
          [DECLARED_HASH_KEY]: plan.judgedHash,
          ...(reads ? { [DECLARED_AT_KEY]: declaredAt } : {}),
        },
        reads,
      }
    })
  )

  const answered: FilesDocument[] = []
  for (let start = 0; start < declared.length; start += DECLARED_AT_ONCE) {
    answered.push(...(await sent(organizationId, declared.slice(start, start + DECLARED_AT_ONCE))))
  }
  const taken = new Set(answered.map((document) => document.id))
  for (const plan of reading) {
    const { id, filename } = plan.row.document
    if (taken.has(id)) announceIngestStarted(organizationId, { documentId: id, filename, attempt: attempts.get(id) ?? null, round: plan.round })
  }
  await applyFilesStates(organizationId, answered, 'read', 'declared')
  return answered
}
