import type { CitationFinding } from '@/lib/citations/citation-types'
import type { CitationEventKind } from '@/lib/db/schema/citation-events'

export type {
  CitationDefectSample as DefectSampleDto,
  CitationFinding as FindingDto,
  CitationFindingId as FindingId,
  CitationHealthSnapshot as SnapshotDto,
  CitationOrganizationTotal as OrganizationDto,
} from '@/lib/citations/citation-types'
export type { MissingSourceAction, MissingSourceCandidate as MissingSourceDto } from '@/lib/citations/missing-sources'
export type { CitationEventSeverity as Severity } from '@/lib/db/schema/citation-events'

export const DEFECT_KINDS = [
  'answer_ungrounded',
  'citations_removed',
  'quote_unverified',
  'registry_empty',
  'citation_fallback',
  'confidence_capped',
] as const satisfies readonly CitationEventKind[]

export type FindingSeverity = CitationFinding['severity']

export interface FindingCopy {
  title: string
  meaning: string
  action: string
}
