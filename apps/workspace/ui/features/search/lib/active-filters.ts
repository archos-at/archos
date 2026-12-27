import { DOCUMENT_REFERENCE_KINDS } from '@/lib/documents/dossier'
import type { AnnotationFilters, DocumentFilters, FactFilter, SearchKind } from '@/lib/search/search-wire'
import { compactFilters, EMPTY_SEARCH_STATE, severalKinds, shownAnnotationFilters, withOlderRevisions, type SearchUrlState } from './search-url'

export type ActiveFilterValue =
  | { kind: 'text'; text: string }
  | { kind: 'documentType'; value: string }
  | { kind: 'partyRole'; role: string | null; name: string | null }
  | { kind: 'readState'; value: string }
  | { kind: 'fact'; fact: FactFilter }
  | { kind: 'factKey'; key: string }
  | { kind: 'range'; from: string | number | null; to: string | number | null }
  | { kind: 'kinds'; kinds: readonly SearchKind[] }
  | { kind: 'project'; projectId: string }
  | { kind: 'uploader'; userId: string }
  | { kind: 'annotationStatus'; value: string }
  | { kind: 'annotationKind'; value: string }
  | { kind: 'flag' }

export type FilterNames = (dimension: 'project' | 'uploader', value: string) => string | null

export interface ActiveFilter {
  id: string
  labelKey: string
  value: ActiveFilterValue
  next: SearchUrlState
}

function referenceName(token: string): string {
  const kind = token.slice(0, Math.max(0, token.indexOf(':')))
  return (DOCUMENT_REFERENCE_KINDS as readonly string[]).includes(kind) ? token.slice(kind.length + 1) : token
}

export function activeFilters(state: SearchUrlState): ActiveFilter[] {
  const f = state.filters
  const out: ActiveFilter[] = []
  const without = (patch: Partial<DocumentFilters>): SearchUrlState => ({ ...state, filters: compactFilters({ ...f, ...patch }) })
  const each = <T>(values: readonly T[] | undefined, field: keyof DocumentFilters, labelKey: string, value: (entry: T) => ActiveFilterValue, id: (entry: T) => string): void => {
    for (const entry of values ?? []) {
      out.push({
        id: `${String(field)}:${id(entry)}`,
        labelKey,
        value: value(entry),
        next: without({ [field]: (values ?? []).filter((other) => other !== entry) } as Partial<DocumentFilters>),
      })
    }
  }
  const text = (entry: string): ActiveFilterValue => ({ kind: 'text', text: entry })
  const same = (entry: string): string => entry

  const kinds = severalKinds(state)
  if (kinds) out.push({ id: 'kinds', labelKey: 'kindFilter.label', value: { kind: 'kinds', kinds }, next: { ...state, kinds: null } })
  if (state.projectId) {
    out.push({ id: 'project', labelKey: 'facets.project', value: { kind: 'project', projectId: state.projectId }, next: { ...state, projectId: null } })
  }
  each(f.projectIds, 'projectIds', 'facets.project', (projectId) => ({ kind: 'project', projectId }), same)
  each(f.documentTypes, 'documentTypes', 'facets.documentType', (value) => ({ kind: 'documentType', value }), same)
  each(f.tags, 'tags', 'facets.tag', text, same)
  if (f.planNumber) out.push({ id: 'planNumber', labelKey: 'filters.planNumber', value: text(f.planNumber), next: without({ planNumber: undefined }) })
  each(f.planIndex, 'planIndex', 'filters.planIndex', text, same)
  if (f.planDate) {
    out.push({ id: 'planDate', labelKey: 'filters.planDate', value: { kind: 'range', from: f.planDate.from ?? null, to: f.planDate.to ?? null }, next: without({ planDate: undefined }) })
  }
  each(f.scale, 'scale', 'filters.scale', text, same)
  if (!f.currentOnly && state.view === 'list') {
    out.push({ id: 'olderRevisions', labelKey: 'filters.olderRevisions', value: { kind: 'flag' }, next: withOlderRevisions(state, false) })
  }
  each(f.parties, 'parties', 'filters.parties', (party) => ({ kind: 'partyRole', role: party.role ?? null, name: party.name ?? null }), (party) => `${party.role ?? ''}:${party.name ?? ''}`)
  if (f.place) out.push({ id: 'place', labelKey: 'filters.place', value: text(f.place), next: without({ place: undefined }) })
  each(f.municipalities, 'municipalities', 'facets.municipality', text, same)
  each(f.facts, 'facts', 'filters.fact', (fact) => ({ kind: 'fact', fact }), (fact) => `${fact.key}:${fact.equals ?? ''}:${fact.min ?? ''}:${fact.max ?? ''}`)
  each(f.cites, 'cites', 'filters.cites', (token) => text(referenceName(token)), same)
  if (f.citedBy) out.push({ id: 'citedBy', labelKey: 'filters.citedBy', value: { kind: 'flag' }, next: without({ citedBy: undefined }) })
  if (f.citing) out.push({ id: 'citing', labelKey: 'filters.citing', value: { kind: 'flag' }, next: without({ citing: undefined }) })
  for (const field of ['documentDate', 'photographed'] as const) {
    const days = f[field]
    if (days) out.push({ id: field, labelKey: `filters.${field}`, value: { kind: 'range', from: days.from ?? null, to: days.to ?? null }, next: without({ [field]: undefined }) })
  }
  if (f.uploaded) {
    out.push({ id: 'uploaded', labelKey: 'filters.uploaded', value: { kind: 'range', from: f.uploaded.from ?? null, to: f.uploaded.to ?? null }, next: without({ uploaded: undefined }) })
  }
  each(f.uploadedBy, 'uploadedBy', 'filters.uploadedBy', (userId) => ({ kind: 'uploader', userId }), same)
  each(f.states, 'states', 'facets.state', (value) => ({ kind: 'readState', value }), same)
  if (f.factsChanged) out.push({ id: 'factsChanged', labelKey: 'filters.factsChanged', value: { kind: 'flag' }, next: without({ factsChanged: undefined }) })
  each(f.changedFacts, 'changedFacts', 'facets.changedFact', (key) => ({ kind: 'factKey', key }), same)
  if (f.incompleteRead) out.push({ id: 'incompleteRead', labelKey: 'filters.incompleteRead', value: { kind: 'flag' }, next: without({ incompleteRead: undefined }) })
  each(f.fileTypes, 'fileTypes', 'facets.fileType', text, same)
  if (f.pages) {
    out.push({ id: 'pages', labelKey: 'filters.pages', value: { kind: 'range', from: f.pages.min ?? null, to: f.pages.max ?? null }, next: without({ pages: undefined }) })
  }
  if (f.includeArchived) out.push({ id: 'includeArchived', labelKey: 'filters.includeArchived', value: { kind: 'flag' }, next: without({ includeArchived: undefined }) })
  out.push(...activeAnnotationFilters(state))
  return out
}

function activeAnnotationFilters(state: SearchUrlState): ActiveFilter[] {
  const a = shownAnnotationFilters(state)
  const without = (patch: Partial<AnnotationFilters>): SearchUrlState => ({ ...state, annotationFilters: compactFilters({ ...a, ...patch }) })
  return [
    ...(a.statuses ?? []).map(
      (status): ActiveFilter => ({
        id: `annotationStatus:${status}`,
        labelKey: 'filters.annotationStatus',
        value: { kind: 'annotationStatus', value: status },
        next: without({ statuses: a.statuses?.filter((other) => other !== status) }),
      })
    ),
    ...(a.kinds ?? []).map(
      (kind): ActiveFilter => ({
        id: `annotationKind:${kind}`,
        labelKey: 'filters.annotationKind',
        value: { kind: 'annotationKind', value: kind },
        next: without({ kinds: a.kinds?.filter((other) => other !== kind) }),
      })
    ),
    ...(['assignedToMe', 'createdByMe'] as const).flatMap((field): ActiveFilter[] =>
      a[field] ? [{ id: field, labelKey: `filters.${field}`, value: { kind: 'flag' }, next: without({ [field]: undefined }) }] : []
    ),
  ]
}

export function clearFilters(state: SearchUrlState): SearchUrlState {
  return { ...state, kinds: severalKinds(state) ? null : state.kinds, filters: EMPTY_SEARCH_STATE.filters, annotationFilters: undefined, projectId: null }
}

export function splitList(value: string): string[] {
  return [...new Set(value.split(',').map((part) => part.trim()).filter((part) => part !== ''))]
}
