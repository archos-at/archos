'use client'

import type { JSX } from 'react'
import { Suspense } from 'react'
import { LawMapPage } from '@/features/platform/components/law-map/law-map-page'
import { LAW_MAP_AT_REVISIONS } from '../_fixtures/law-map-at'

const REQUEST_ID = '5907f5cb-8443-43bd-8b82-02f28d563dfd'

const claims = (body: Record<string, unknown>) => Object.entries(body).map(([path, value]) => ({ path, value, decision: null as string | null }))
const BASE_URL = 'https://www.oib.or.at/sites/default/files/richtlinien/2023'

const OTHERS = [
  {
    revisionId: 'rev-source:at-oib',
    recordId: 'source:at-oib',
    type: 'source',
    createdBy: 'user_a',
    citations: [{ url: 'https://www.oib.or.at/de/oib-richtlinien', quote: 'OIB-Richtlinien 2023' }],
    claims: claims({
      title: 'OIB-Richtlinien',
      territoryId: 'AT',
      protocol: 'web_document',
      format: 'pdf_document',
      hosts: ['www.oib.or.at'],
      dataFlow: 'public_only',
      monitorKind: 'none',
      monitorIntervalHours: 24,
      licence: 'public_open',
      config: {
        id: 'at-oib',
        title: 'OIB-Richtlinien',
        hosts: ['www.oib.or.at'],
        terms: { url: 'https://www.oib.or.at/de/impressum', licence: 'public_open', attribution: '© Österreichisches Institut für Bautechnik', checked: '2026-11-10' },
        monitor: { kind: 'none', interval_hours: 24 },
        access: { documents: [1, 2, 3, 4, 5, 6].map((n) => ({ id: `oib-rl-${n}`, url: `${BASE_URL}/oib-rl_${n}_ausgabe_mai_2023.pdf`, title: `OIB-RL ${n}` })) },
        engine: {},
        fixtures: [{ name: 'oib-rl-2', operation: 'document', args: { id: 'oib-rl-2' }, responses: { [`${BASE_URL}/oib-rl_2_ausgabe_mai_2023.pdf`]: { capture_id: '7c0d5a1e-3f43-4b8e-9a51-2d1f6e0b9c11' } }, expect: { min_passages: 30 } }],
      },
    }),
  },
  {
    revisionId: 'rev-golden_case:at-9-escape-route',
    recordId: 'golden_case:at-9-escape-route',
    type: 'golden_case',
    createdBy: 'user_a',
    citations: [],
    claims: claims({
      question: 'Wie lang darf der Fluchtweg bis zum Treppenhaus in einem Wohnhaus der Gebäudeklasse 4 sein?',
      language: 'de-AT',
      context: { territoryId: 'AT-9', facts: { building_class: 'GK4' }, referenceDate: null, note: null },
      expected: { values: [{ label: 'Fluchtweglänge', anyOf: ['40 m'], grounding: 'text' }], edition: null, citations: [{ designation: 'OIB-RL 2', alsoKnownAs: [], locus: 'Pkt. 5.1.1', grounding: 'text' }] },
      mustNot: [{ kind: 'source', id: 'web-copy', sourceKinds: ['web'], naming: [] }],
      tags: [],
    }),
  },
]
const MODE = typeof window === 'undefined' ? null : new URLSearchParams(window.location.search).get('mode')
const LOOSE_TEXT = { revisionId: 'r-loose', recordId: 'manifestation:released-guide-2019-text', type: 'manifestation', createdBy: 'user_a', createdAt: '2026-11-10T16:42:01Z', citations: [], claims: [{ path: 'editionId', value: 'edition:released-guide-2019', decision: null }, { path: 'corpusFile', value: null, decision: null }, { path: 'licenceClass', value: 'public_domain', decision: null }] }
const STATE =
  MODE === 'alone'
    ? { status: 'approved', approval: 'single', secondReview: { state: 'due', by: null, at: null }, secondReviewRoles: [{ role: 'counsel', state: 'due', by: null, at: null }] }
    : MODE === 'agent'
      ? { status: 'approved', approval: 'single', secondReview: null, secondReviewRoles: [] }
    : MODE === 'draft'
      ? { status: 'draft', approval: 'four_eyes', secondReview: null, secondReviewRoles: [] }
      : { status: 'submitted', approval: 'four_eyes', secondReview: null, secondReviewRoles: [] }
const SUMMARY = { id: REQUEST_ID, title: 'Austria: Länder, building laws, OIB-Richtlinien and their adoption per Land', countryId: 'AT', status: STATE.status, createdBy: 'user_a', createdAt: '2026-11-10T16:42:01Z', origin: 'operator', sourceRecordId: null, monitorFinding: null, approval: STATE.approval, secondReview: STATE.secondReview, revisionCount: LAW_MAP_AT_REVISIONS.length + OTHERS.length }
const COMPARED = { approvedFor: 'user_a', comparedWith: [{ sourceId: 'at-ris', url: 'https://www.ris.bka.gv.at/Dokumente/Landesnormen/LST40025410/LST40025410.html', sha256: 'c85be43b', comparedAt: '2026-12-27T15:14:00Z' }], readBy: { model: 'openai/gpt-6-sol', readAt: '2026-12-27T15:15:00Z' } }
const DOUBTS = [
  { claim: 'validFrom', kind: 'contradicted', detail: 'Die Zeile nennt für dieses Land ein anderes Datum.' },
  { claim: 'entry', kind: 'left_out', detail: 'Punkt 2.2 ist ausgenommen.' },
]
const agentApproved = <T extends object>(revisions: T[]) => (MODE === 'agent' ? revisions.map((revision) => ({ ...revision, agentApproval: COMPARED })) : MODE === 'doubt' ? revisions.map((revision) => ({ ...revision, readerDoubts: DOUBTS })) : revisions)
const VIEW = { ...SUMMARY, submittedAt: '2026-11-10T17:00:00Z', publishedAt: null, revisions: agentApproved([...LAW_MAP_AT_REVISIONS, ...OTHERS, ...(MODE === 'draft' ? [LOOSE_TEXT] : [])]), texts: [], captures: [], sourcesUnchecked: false, warnings: [], awaiting: STATE.status === 'submitted' ? ['domain_expert'] : [], secondReviewRoles: STATE.secondReviewRoles, approvals: MODE === 'agent' ? [{ approver: 'user_a', role: 'domain_expert', decisionSource: 'handed_over', decidedAt: '2026-12-27T17:00:00Z', overrideReason: 'Approved by the agent on the confirmation handed over to it.' }] : [], releases: [] }

if (typeof window !== 'undefined' && process.env.NODE_ENV === 'development') {
  const w = window as unknown as { __lawMapShim?: boolean }
  if (!w.__lawMapShim) {
    w.__lawMapShim = true
    const real = window.fetch.bind(window)
    window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
      if (url.startsWith('/api/platform/knowledge/change-requests?countryId=')) return Response.json({ changeRequests: [SUMMARY], nextCursor: null })
      if (url === '/api/platform/knowledge/sources') return Response.json({ sources: [{ sourceKey: 'at-ris', origin: 'built_in', countryId: 'AT', hosts: [{ host: 'www.ris.bka.gv.at', state: 'active', usableUntil: null }] }], builtInUnavailable: null })
      if (url === `/api/platform/knowledge/change-requests/${REQUEST_ID}/review` && init?.method === 'POST') {
        const body = JSON.parse(String(init.body)) as { decisions: { revisionId: string; claimPath: string; decision: string }[] }
        for (const one of body.decisions) {
          const claim = VIEW.revisions.find((revision) => revision.revisionId === one.revisionId)?.claims.find((candidate) => candidate.path === one.claimPath) as { decision: string | null } | undefined
          if (claim) claim.decision = one.decision
        }
        return Response.json({ recorded: body.decisions.length })
      }
      if (url === `/api/platform/knowledge/change-requests/${REQUEST_ID}`) return Response.json(VIEW)
      return real(input, init)
    }
  }
}

export default function LawMapDevPage(): JSX.Element {
  return (
    <div className="mx-auto max-w-5xl p-4 sm:p-8">
      <Suspense>
        <LawMapPage countryId="AT" today="2026-11-11" />
      </Suspense>
    </div>
  )
}
