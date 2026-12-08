import { FOUND_IN } from '@/lib/project-profile/intake-options'
import { documentReadFamily } from '@/lib/documents/document-status'
import type { DossierDocumentType } from '@/lib/documents/dossier'
import type { DocumentTypeTag } from '@/lib/documents/tag-vocabulary'
import {
  MAX_UNREADABLE_SOURCES,
  SOURCE_DOCUMENT_KINDS,
  type Need,
  type SourceDocumentKind,
  type UnreadableReason,
  type UnreadableSource,
} from './types'

interface SourceDocumentMatch {
  types: readonly DossierDocumentType[]
  tags: readonly DocumentTypeTag[]
  names: readonly string[]
}

const SOURCE_DOCUMENT_MATCHES: { [K in keyof typeof FOUND_IN]: SourceDocumentMatch } = {
  titleBlock: { types: ['submission_drawing'], tags: [], names: ['einreichplan', 'plankopf'] },
  siteLayout: { types: ['site_plan'], tags: [], names: ['lageplan', 'site plan', 'siteplan'] },
  submissionSiteLayout: { types: ['site_plan'], tags: [], names: ['lageplan', 'site plan', 'siteplan'] },
  floorLayout: { types: [], tags: ['Grundriss'], names: ['grundriss', 'floor plan', 'floorplan'] },
  section: { types: [], tags: ['Schnitt'], names: ['schnitt', 'section'] },
  elevation: { types: [], tags: ['Ansicht'], names: ['ansicht', 'fassade', 'elevation'] },
  buildingDescription: { types: ['building_description'], tags: [], names: ['baubeschreibung', 'building description'] },
  permit: { types: ['permit'], tags: ['Bescheid'], names: ['bescheid', 'baubewilligung', 'baugenehmigung'] },
  landRegister: { types: [], tags: [], names: ['grundbuch'] },
  zoning: { types: ['zoning_plan'], tags: ['Flächenwidmungsplan'], names: ['flachenwidmung', 'flaechenwidmung'] },
  developmentPlan: { types: ['zoning_plan'], tags: ['Bebauungsplan'], names: ['bebauungsplan', 'plandokument'] },
  energyCertificate: { types: ['energy_certificate'], tags: [], names: ['energieausweis', 'energy certificate'] },
  fireSafety: { types: ['fire_safety_concept'], tags: [], names: ['brandschutz', 'fire safety'] },
  structural: { types: ['structural_analysis'], tags: [], names: ['statik', 'tragwerk'] },
  hazardZonePlan: { types: [], tags: [], names: ['gefahrenzone'] },
  contaminatedSites: { types: [], tags: [], names: ['altlast', 'verdachtsflach'] },
  noise: { types: [], tags: [], names: ['larmgutachten', 'laermgutachten', 'schallschutz', 'noise'] },
  heritageList: { types: [], tags: [], names: ['denkmal'] },
}

const KIND_OF_FOUND_IN: ReadonlyMap<string, SourceDocumentKind> = new Map(
  SOURCE_DOCUMENT_KINDS.map((kind) => [FOUND_IN[kind], kind])
)

export function sourceDocumentKinds(foundIn: readonly string[]): SourceDocumentKind[] {
  return [...new Set(foundIn.flatMap((label) => KIND_OF_FOUND_IN.get(label) ?? []))]
}

export interface ReadingOutcome {
  fileName: string
  status: string | null
  documentType: string | null
  tags: readonly string[]
  pagesNotRead: number | null
}

export function unreadableReason(document: ReadingOutcome): UnreadableReason | null {
  if (documentReadFamily(document.status) === 'failed') return 'failed'
  return (document.pagesNotRead ?? 0) > 0 ? 'partial' : null
}

const nameWords = (fileName: string): string =>
  fileName
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')

export function documentHolds(kind: SourceDocumentKind, document: ReadingOutcome): boolean {
  const match = SOURCE_DOCUMENT_MATCHES[kind]
  if (document.documentType && (match.types as readonly string[]).includes(document.documentType)) return true
  if (document.tags.some((tag) => (match.tags as readonly string[]).includes(tag))) return true
  const words = nameWords(document.fileName)
  return match.names.some((name) => words.includes(name))
}

export function unreadableSourcesOf(
  kinds: readonly SourceDocumentKind[],
  documents: readonly ReadingOutcome[]
): UnreadableSource[] {
  const found = new Map<string, UnreadableReason>()
  for (const document of documents) {
    const reason = unreadableReason(document)
    if (!reason || found.has(document.fileName)) continue
    if (kinds.some((kind) => documentHolds(kind, document))) found.set(document.fileName, reason)
  }
  return [...found.entries()]
    .sort(([a, x], [b, y]) => (x === y ? a.localeCompare(b, 'de') : x === 'failed' ? -1 : 1))
    .slice(0, MAX_UNREADABLE_SOURCES)
    .map(([fileName, reason]) => ({ fileName: fileName.slice(0, 500), reason }))
}

export function withUnreadableSources(needs: readonly Need[], documents: readonly ReadingOutcome[]): Need[] {
  const unreadable = documents.filter((document) => unreadableReason(document) !== null)
  if (unreadable.length === 0) return [...needs]
  return needs.map((need) => {
    if (need.state !== 'open' || !need.sourceDocuments?.length) return need
    const sources = unreadableSourcesOf(need.sourceDocuments, unreadable)
    return sources.length > 0 ? { ...need, unreadable: sources } : need
  })
}
