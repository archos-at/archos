import 'server-only'
import type { PhotoCapture } from '../documents/photo-capture'
import type { DocumentMetadata } from '../documents/reconcile-status/reading-metadata'
import { parseDossier, parseReadingCoverage } from '../documents/dossier'
import { parseRevisionFacts } from '../documents/revision-facts'
import type { FilesCapture, FilesDocument, FilesLearned } from '../files-contract/types.generated'

export type Searchable = Extract<FilesDocument, { state: 'searchable' }>

export function isSearchable(document: FilesDocument): document is Searchable {
  return document.state === 'searchable' && document.wanted === 'searchable'
}

export function metadataOfLearned(document: Searchable): DocumentMetadata {
  const meta: DocumentMetadata = {}
  if (document.pages > 0) meta.pageCount = document.pages
  if (document.passages > 0) meta.chunkCount = document.passages
  const learned = document.learned
  const facts = learned?.document?.facts
  if (facts?.summary) meta.summary = facts.summary
  const declared = document.reading.facts ?? {}
  const topics = declared.topics ?? facts?.topics ?? []
  if (topics.length > 0) meta.topics = topics
  if (declared.tags) meta.tags = declared.tags
  else if (facts) meta.tags = [facts.tag]
  const dossier = parseDossier(facts)
  if (dossier) meta.dossier = dossier
  const revisionFacts = parseRevisionFacts(learned?.sheet)
  if (revisionFacts) meta.revisionFacts = revisionFacts
  if (learned?.references?.length) meta.docReferences = learned.references
  if (learned?.capture) meta.capture = captureOf(learned.capture)
  const coverage = learned ? coverageOf(learned) : null
  if (coverage) meta.coverage = coverage
  const contentTypes = learned ? contentTypesOf(learned) : []
  if (contentTypes.length > 0) meta.contentTypes = contentTypes
  return meta
}

export function supersededOf(document: FilesDocument): boolean {
  return document.reading.facts?.superseded ?? false
}

function captureOf({ captured_at, position, camera }: FilesCapture): PhotoCapture {
  return { ...(captured_at ? { capturedAt: captured_at } : {}), ...position, ...(camera ? { camera } : {}) }
}

function contentTypesOf({ coverage }: FilesLearned): string[] {
  return [
    ...(coverage.text + coverage.transcribed > 0 ? ['text'] : []),
    ...(coverage.drawings_read > 0 ? ['drawing'] : []),
  ]
}

function coverageOf(learned: FilesLearned): DocumentMetadata['coverage'] | null {
  const { coverage } = learned
  return parseReadingCoverage({
    ...coverage,
    pages: coverage.pages + coverage.unreadable,
    not_read: coverage.not_read + coverage.unreadable,
    reasons: {
      unreadable: coverage.unreadable,
      render_cap: coverage.render_cap,
      vision_failed: coverage.vision_failed,
      transcription_failed: coverage.transcription_failed,
      transcription_cap: coverage.transcription_cap,
    },
  })
}
