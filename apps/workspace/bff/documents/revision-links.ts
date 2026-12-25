export const REVISION_BASES = ['title_block', 'name', 'content', 'sheet'] as const
export type RevisionBasis = (typeof REVISION_BASES)[number]

export interface RevisionRef {
  id: string
  filename: string
}

export const REVISION_DOUBTS = ['title', 'type', 'name', 'place', 'number', 'index', 'order', 'reading'] as const
export type RevisionDoubt = (typeof REVISION_DOUBTS)[number]

/** `confirmed`: a person linked it. `open`: read as newer, nobody confirmed it. `unclear`: it may be newer, what was read clashes. */
export type NewestStanding = 'confirmed' | 'open' | 'unclear'

export interface NewestRevision extends RevisionRef {
  index: string | null
  standing: NewestStanding
  steps: number
}

export interface RevisionLinks {
  supersededBy: RevisionRef | null
  supersedes: RevisionRef[]
  suggestion: { of: RevisionRef; confidence: number; reason: string; basis: RevisionBasis } | null
  newest?: NewestRevision | null
  changeSummary: { text: string; basis: RevisionRef | 'previous' } | null
  history?: RevisionHistoryEntry[]
}

export interface RevisionHistoryEntry extends RevisionRef {
  createdAt: string | null
  changeSummary: string | null
}

export const REVISION_MAX_HISTORY = 40

export const EMPTY_REVISION_LINKS: RevisionLinks = { supersededBy: null, supersedes: [], suggestion: null, changeSummary: null }

export const REVISION_MAX_NAME_LENGTH = 255
export const REVISION_MAX_REFS = 20
export const REVISION_MAX_REASON_LENGTH = 400
export const REVISION_MAX_SUMMARY_LENGTH = 2000

export interface NewerRead {
  by: string
  reason: string
  basis: RevisionBasis
  doubts: RevisionDoubt[]
}

export interface RevisionLinkNames {
  newer?: NewerRead | null
  supersededBy: string | null
  supersedes: string[]
  suggestion: { of: string; confidence: number; reason: string; basis: RevisionBasis } | null
  change: { text: string; basis: string | null } | null
}

export interface RawRevisionLinkFields {
  superseded_by?: unknown
  supersedes?: unknown
  revision_suggestion?: unknown
  newer_suggestion?: unknown
  change_summary?: unknown
  change_basis?: unknown
}

const asName = (value: unknown): string | null =>
  typeof value === 'string' && value.length > 0 && value.length <= REVISION_MAX_NAME_LENGTH ? value : null

const asText = (value: unknown, max: number): string | null => {
  if (typeof value !== 'string') return null
  const text = value.trim()
  return text.length > 0 ? text.slice(0, max) : null
}

const asConfidence = (value: unknown): number | null =>
  typeof value === 'number' && Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : null

function parseSuggestion(raw: unknown): RevisionLinkNames['suggestion'] {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null
  const fields = raw as Record<string, unknown>
  const of = asName(fields.of_id) ?? asName(fields.of)
  const confidence = asConfidence(fields.confidence)
  const basis = fields.basis
  if (of === null || confidence === null || !isBasis(basis)) return null
  return { of, confidence, reason: asText(fields.reason, REVISION_MAX_REASON_LENGTH) ?? '', basis }
}

const isBasis = (value: unknown): value is RevisionBasis => REVISION_BASES.some((basis) => basis === value)

const isDoubt = (value: unknown): value is RevisionDoubt => REVISION_DOUBTS.some((doubt) => doubt === value)

const doubtsOf = (raw: unknown): RevisionDoubt[] =>
  Array.isArray(raw) ? [...new Set(raw.map((value): RevisionDoubt => (isDoubt(value) ? value : 'reading')))] : []

function parseNewer(raw: unknown): NewerRead | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null
  const fields = raw as Record<string, unknown>
  const by = asName(fields.by_id) ?? asName(fields.by)
  if (by === null || !isBasis(fields.basis)) return null
  return { by, reason: asText(fields.reason, REVISION_MAX_REASON_LENGTH) ?? '', basis: fields.basis, doubts: doubtsOf(fields.doubts) }
}

export function parseRevisionLinkNames(raw: RawRevisionLinkFields): RevisionLinkNames | null {
  const supersedes = Array.isArray(raw.supersedes)
    ? [...new Set(raw.supersedes.map(asName).filter((name): name is string => name !== null))].slice(
        0,
        REVISION_MAX_REFS,
      )
    : []
  const changeText = asText(raw.change_summary, REVISION_MAX_SUMMARY_LENGTH)

  const names: RevisionLinkNames = {
    supersededBy: asName(raw.superseded_by),
    supersedes,
    suggestion: parseSuggestion(raw.revision_suggestion),
    newer: parseNewer(raw.newer_suggestion),
    change: changeText === null ? null : { text: changeText, basis: asName(raw.change_basis) },
  }
  const empty =
    names.supersededBy === null && supersedes.length === 0 && names.suggestion === null && !names.newer && names.change === null
  return empty ? null : names
}

export function referencedNames(names: RevisionLinkNames, ownName: string): string[] {
  const all = [
    names.supersededBy,
    ...names.supersedes,
    names.suggestion?.of ?? null,
    names.change?.basis ?? null,
  ]
  return [...new Set(all.filter((name): name is string => name !== null && name !== ownName))]
}

export function resolveRevisionLinks(
  names: RevisionLinkNames | null,
  ownName: string,
  lookup: (filename: string) => RevisionRef | null,
): RevisionLinks | null {
  if (!names) return null
  const resolve = (filename: string | null): RevisionRef | null =>
    filename === null || filename === ownName ? null : lookup(filename)

  const supersededBy = resolve(names.supersededBy)

  const seen = new Set<string>()
  const supersedes: RevisionRef[] = []
  for (const filename of names.supersedes) {
    const ref = resolve(filename)
    if (ref && !seen.has(ref.id)) {
      seen.add(ref.id)
      supersedes.push(ref)
    }
  }

  const suggestedOf = names.suggestion ? resolve(names.suggestion.of) : null
  const suggestion =
    names.suggestion && suggestedOf
      ? { of: suggestedOf, confidence: names.suggestion.confidence, reason: names.suggestion.reason, basis: names.suggestion.basis }
      : null

  let changeSummary: RevisionLinks['changeSummary'] = null
  if (names.change) {
    const { text, basis } = names.change
    if (basis === null || basis === ownName) {
      changeSummary = { text, basis: 'previous' }
    } else {
      const ref = lookup(basis)
      if (ref) changeSummary = { text, basis: ref }
    }
  }

  if (!supersededBy && supersedes.length === 0 && !suggestion && !changeSummary) return null
  return { supersededBy, supersedes, suggestion, changeSummary }
}

export function changeSummaryAgainst(summary: RevisionLinks['changeSummary'], olderId: string): string | null {
  if (!summary || summary.basis === 'previous') return null
  return summary.basis.id === olderId ? summary.text : null
}

export const COMPARED_CHANGE_LINES = 5

export interface ComparedChange {
  olderDocumentId: string
  differences: number
  lines: readonly string[]
}

/** On a drawing the comparison laid on the revision before, what it found is what changed; the summaries of the two only guessed. */
export function withComparedChange(links: RevisionLinks | null, ownId: string, compared: ComparedChange | null): RevisionLinks | null {
  if (!compared || compared.differences === 0) return links
  const known = [...(links?.supersedes ?? []), ...(links?.history ?? [])]
  const summarized = links?.changeSummary?.basis
  if (summarized && summarized !== 'previous') known.push(summarized)
  const ref = known.find((candidate) => candidate.id === compared.olderDocumentId)
  const basis: RevisionRef | 'previous' | null = compared.olderDocumentId === ownId ? 'previous' : ref ? { id: ref.id, filename: ref.filename } : null
  const lines = compared.lines.slice(0, COMPARED_CHANGE_LINES)
  const changeSummary = basis && lines.length > 0 ? { text: lines.map((line) => `- ${line}`).join('\n'), basis } : null
  if (!links && !changeSummary) return null
  return { ...(links ?? EMPTY_REVISION_LINKS), changeSummary }
}
