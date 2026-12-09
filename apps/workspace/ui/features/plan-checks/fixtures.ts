import type { PlanCheckView } from '@/lib/plan-checks/wire'

export const FIXTURE_PROJECT = '00000000-0000-4000-8000-0000000000a1'
export const FIXTURE_CHECK = '00000000-0000-4000-8000-0000000000c1'
export const FIXTURE_DOCUMENT = '00000000-0000-4000-8000-0000000000d1'

/** A plan check as the server answers it, for specs and the preview route. */
export function planCheckFixture(over: Partial<PlanCheckView> = {}): PlanCheckView {
  return {
    id: FIXTURE_CHECK,
    projectId: FIXTURE_PROJECT,
    title: 'Floor plans against the room schedule',
    purpose: 'Permit submission next week',
    focus: ['areas'],
    status: 'planned',
    startedBy: 'user_anna',
    startedByName: 'Anna Weber',
    startedByKind: 'agent',
    confirmedBy: null,
    conversationId: null,
    createdAt: '2026-12-02T09:00:00.000Z',
    startedAt: null,
    finishedAt: null,
    summary: null,
    progress: { done: 0, total: 2 },
    findings: 0,
    documents: [
      {
        documentId: FIXTURE_DOCUMENT,
        name: 'Ground floor.pdf',
        versionId: '00000000-0000-4000-8000-0000000000e1',
        versionNumber: 3,
        isCurrentVersion: true,
        role: 'subject',
        pages: null,
        note: null,
      },
      {
        documentId: '00000000-0000-4000-8000-0000000000d2',
        name: 'Room schedule.xlsx',
        versionId: '00000000-0000-4000-8000-0000000000e2',
        versionNumber: 1,
        isCurrentVersion: true,
        role: 'reference',
        pages: null,
        note: null,
      },
    ],
    points: [
      { id: '00000000-0000-4000-8000-0000000000f1', position: 1, text: 'Room areas against the room schedule', outcome: 'planned', reason: null },
      { id: '00000000-0000-4000-8000-0000000000f2', position: 2, text: 'Usable areas per unit match', outcome: 'planned', reason: null },
    ],
    findingList: [],
    counts: { byGroup: { deviation: 0, undecidable: 0, not_read: 0, note: 0, met: 0 }, proposed: 0, taken: 0, discarded: 0, setAside: 0 },
    notRaised: [],
    coverage: { checked: 0, notChecked: 0, undecidable: 0, open: 2 },
    effort: { pages: null, minutes: { low: 5, high: 13 } },
    canEdit: true,
    canStart: true,
    ...over,
  }
}

/** The same check once it ran: two findings, one point not decidable. */
export function finishedPlanCheckFixture(): PlanCheckView {
  return planCheckFixture({
    status: 'done',
    confirmedBy: 'user_anna',
    conversationId: 's_00000000_0000_4000_8000_000000000001',
    startedAt: '2026-12-02T09:01:00.000Z',
    finishedAt: '2026-12-02T09:09:00.000Z',
    summary: 'Two rooms differ from the room schedule; the storage rooms carry no area in it.',
    progress: { done: 2, total: 2 },
    findings: 4,
    points: [
      { id: '00000000-0000-4000-8000-0000000000f1', position: 1, text: 'Room areas against the room schedule', outcome: 'checked', reason: null },
      {
        id: '00000000-0000-4000-8000-0000000000f2',
        position: 2,
        text: 'Usable areas per unit match',
        outcome: 'undecidable',
        reason: 'The room schedule states no usable areas per unit.',
      },
    ],
    findingList: [
      { annotationId: '00000000-0000-4000-8000-000000000a01', documentId: FIXTURE_DOCUMENT, number: 4, page: 1, region: [0.18, 0.3, 0.12, 0.1], kind: 'defect', group: 'deviation', status: 'proposed', body: 'Room 0.12 reads 18.4 m², the schedule 17.9 m².', setAside: null },
      { annotationId: '00000000-0000-4000-8000-000000000a02', documentId: FIXTURE_DOCUMENT, number: 5, page: 1, region: [0.42, 0.52, 0.1, 0.12], kind: 'defect', group: 'deviation', status: 'open', body: 'Room 0.14 is missing from the schedule.', setAside: null },
      { annotationId: '00000000-0000-4000-8000-000000000a03', documentId: FIXTURE_DOCUMENT, number: 6, page: 2, region: [0.6, 0.25, 0.08, 0.08], kind: 'question', group: 'undecidable', status: 'proposed', body: 'The storage area carries no figure.', setAside: null },
      {
        annotationId: '00000000-0000-4000-8000-000000000a04',
        documentId: FIXTURE_DOCUMENT,
        number: 7,
        page: 2,
        region: [0.3, 0.62, 0.1, 0.08],
        kind: 'defect',
        group: 'deviation',
        status: 'dismissed',
        body: 'Room 0.21 reads 9.8 m², the schedule 10.2 m².',
        setAside: { reason: 'agreed_with_client', note: 'Built-in wardrobe, agreed on site 28.11.' },
      },
    ],
    counts: { byGroup: { deviation: 2, undecidable: 1, not_read: 0, note: 0, met: 0 }, proposed: 2, taken: 1, discarded: 0, setAside: 1 },
    notRaised: [
      {
        annotationId: '00000000-0000-4000-8000-000000000b01',
        documentId: FIXTURE_DOCUMENT,
        number: 2,
        page: 1,
        body: 'Room 0.03 reads 4.1 m², the schedule 3.9 m².',
        reason: 'intended',
        note: null,
        setAsideBy: 'user_anna',
        setAsideByName: 'Anna Weber',
        setAsideAt: '2026-11-18T14:20:00.000Z',
      },
      {
        annotationId: '00000000-0000-4000-8000-000000000b02',
        documentId: FIXTURE_DOCUMENT,
        number: 3,
        page: 2,
        body: 'Shaft 2.07 is not in the schedule.',
        reason: 'not_relevant',
        note: 'Shafts are not listed in the room schedule.',
        setAsideBy: 'user_jonas',
        setAsideByName: 'Jonas Huber',
        setAsideAt: '2026-11-18T14:22:00.000Z',
      },
    ],
    coverage: { checked: 1, notChecked: 0, undecidable: 1, open: 0 },
    canEdit: false,
    canStart: false,
  })
}
