import type { ContextUse } from './wire'

export function contextUse(designation: string, editionLabel: string, overrides: Partial<ContextUse> = {}): ContextUse {
  return {
    workId: `work:${designation}`,
    editionId: `edition:${designation}:${editionLabel}`,
    role: 'binding',
    qualifier: null,
    via: 'relation',
    route: null,
    roleSince: null,
    date: '2026-11-11',
    freshness: 'current',
    lastCheckedAt: null,
    connectsBy: ['site'],
    labels: [],
    corpusFiles: [],
    title: designation,
    designation,
    editionLabel,
    sourceRefs: [],
    sourceUrl: null,
    language: null,
    textStatus: null,
    applicability: null,
    issuer: null,
    relatedEditionId: null, scopeTerms: [],
    ...overrides,
  }
}
