/**
 * @vitest-environment node
 */

import { beforeEach, describe, expect, it, vi } from 'vitest'

const listed = vi.hoisted(() => vi.fn())
const audited = vi.hoisted(() => vi.fn())
vi.mock('@/lib/projects/repository', () => ({ findProjectInOrg: async () => ({ name: 'Wohnhaus Lend' }) }))
vi.mock('@/lib/audit/service', () => ({ recordAuditEvent: audited }))
vi.mock('./project-marks', async (original) => ({ ...(await original<typeof import('./project-marks')>()), listIssues: listed }))
vi.mock('@/i18n/server', async () => {
  const { translatorFor } = await import('@/i18n/namespace')
  return { getLocale: async () => 'de', getTranslations: async (copy: Parameters<typeof translatorFor>[0]) => translatorFor(copy, 'de') }
})

import { translatorFor } from '@/i18n/namespace'
import { filesCopy } from '@/i18n/namespaces/files'
import { blocksToMarkdown } from './export'
import type { ProjectIssueView } from '@/lib/project-issues/wire'
import { buildProjectProtocol, exportProjectProtocol, groupByDocument, selectionLine } from './project-export'
import { decodeProjectMarkCursor, dueRangeOf, encodeProjectMarkCursor } from './project-marks'
import type { ProjectMarkView } from './project-types'
import { PRODUCT_NAME } from '@/lib/brand'

const t = translatorFor(filesCopy, 'de')

const mark = (overrides: Partial<ProjectMarkView> = {}): ProjectMarkView => ({
  id: `${overrides.documentId ?? 'doc_a'}_${overrides.number ?? 1}`,
  documentId: 'doc_a',
  documentName: 'Grundriss EG.pdf',
  projectId: 'proj_1',
  projectName: 'Wohnhaus Lend',
  number: 1,
  page: 1,
  shape: 'point',
  x: 0.5,
  y: 0.5,
  w: null,
  h: null,
  kind: 'defect',
  body: 'Text',
  basis: null,
  authorKind: 'person',
  status: 'open',
  assigneeUserId: null,
  assigneeName: null,
  dueOn: null,
  revisionNumber: 2,
  onCurrentRevision: true,
  createdBy: 'user_anna',
  createdByName: 'Anna Berger',
  createdAt: '2026-10-07T08:00:00.000Z',
  updatedAt: '2026-10-07T08:00:00.000Z',
  acceptedBy: null,
  acceptedByName: null,
  closedBy: null,
  closedByName: null,
  closedAt: null,
  delegatedBy: null,
  delegatedByName: null,
  delegatedAt: null,
  replies: [],
  canEdit: true,
  canDelete: true,
  ...overrides,
})

describe('dueRangeOf', () => {
  it('reads „überfällig" as before today and „bald" as today through a week ahead', () => {
    expect(dueRangeOf('overdue', '2026-10-18')).toEqual({ before: '2026-10-18' })
    expect(dueRangeOf('soon', '2026-12-28')).toEqual({ from: '2026-12-28', through: '2027-01-04' })
    expect(dueRangeOf(undefined, '2026-10-18')).toBeNull()
  })
})

describe('the cursor', () => {
  it('comes back as it went out, and anything else is a 400', () => {
    const cursor = { due: '9999-12-31', name: 'grundriss „eg“.pdf', documentId: '00000000-0000-4000-8000-000000000001', number: 12 }
    expect(decodeProjectMarkCursor(encodeProjectMarkCursor(cursor))).toEqual(cursor)
    expect(() => decodeProjectMarkCursor('not-a-cursor')).toThrow(expect.objectContaining({ status: 400 }))
  })
})

describe('the project Protokoll', () => {
  const marks = [
    mark({ number: 4, body: 'Lichte Breite der Fluchttür fehlt.', assigneeName: 'Bernd Huber' }),
    mark({ number: 2, body: 'Brandabschnitt prüfen.' }),
    mark({
      number: 5,
      authorKind: 'piloti',
      status: 'proposed',
      body: 'Geländerhöhe unter 1,00 m?',
    }),
    mark({ documentId: 'doc_b', documentName: 'Schnitt A-A.pdf', number: 1, body: 'Höhenkote fehlt.' }),
  ]

  it('groups by document in the order they came, the office’s marks by number and the agent’s proposals apart', () => {
    const groups = groupByDocument(marks)
    expect(groups.map((group) => group.documentName)).toEqual(['Grundriss EG.pdf', 'Schnitt A-A.pdf'])
    expect(groups[0].selection.marks.map((annotation) => annotation.number)).toEqual([2, 4])
    expect(groups[0].selection.proposals.map((annotation) => annotation.number)).toEqual([5])
  })

  it('is the document Protokoll’s entries under a heading per document, with the filters on the cover', () => {
    const protocol = buildProjectProtocol(
      {
        projectName: 'Wohnhaus Lend',
        selection: selectionLine({ status: 'all-live', assignee: 'me', due: 'overdue' }, 'Anna Berger', t),
        exportedAt: new Date('2026-10-18T07:00:00Z'),
        exportedBy: 'Anna Berger',
      },
      groupByDocument(marks),
      t,
      'de',
      []
    )
    expect(protocol.title).toBe('Offene Punkte – Wohnhaus Lend')
    expect(protocol.facts).toContainEqual({
      label: 'Umfang',
      value: `Offene Anmerkungen und Vorschläge von ${PRODUCT_NAME} · Zuständig: Anna Berger · Frist überfällig`,
    })
    expect(protocol.facts).toContainEqual({ label: 'Dokumente', value: '2' })

    const text = blocksToMarkdown(protocol.body)
    expect(text.indexOf('## Grundriss EG.pdf')).toBeLessThan(text.indexOf('Nr. 2 · Seite 1 · Korrektur · offen'))
    expect(text.indexOf('Nr. 2 ·')).toBeLessThan(text.indexOf('Nr. 4 ·'))
    expect(text.indexOf('Nr. 4 ·')).toBeLessThan(text.indexOf(`### Vorschläge von ${PRODUCT_NAME}, nicht geprüft`))
    expect(text.indexOf(`### Vorschläge von ${PRODUCT_NAME}`)).toBeLessThan(text.indexOf('## Schnitt A-A.pdf'))
    expect(text).toContain('**Zuständig:** Bernd Huber')
  })

  it('marks the file composite when the agent’s proposals are in it, and not when only the office’s marks are', () => {
    const header = { projectName: 'Wohnhaus Lend', selection: 'Offene Anmerkungen', exportedAt: new Date(), exportedBy: 'Anna Berger' }
    const withAgent = groupByDocument(marks)
    expect(withAgent.some((group) => group.selection.proposals.length > 0)).toBe(true)
    expect(buildProjectProtocol(header, withAgent, t, 'de', []).aiProvenance).toEqual({ composite: true })

    const officeOnly = groupByDocument(marks.filter((annotation) => annotation.authorKind === 'person'))
    expect(buildProjectProtocol(header, officeOnly, t, 'de', []).aiProvenance).toBeNull()
  })

  it('says so when nothing is in the selection', () => {
    const protocol = buildProjectProtocol(
      { projectName: 'Wohnhaus Lend', selection: 'Offene Anmerkungen', exportedAt: new Date(), exportedBy: 'Anna Berger' },
      [],
      t,
      'de',
      []
    )
    expect(blocksToMarkdown(protocol.body)).toContain('Keine Anmerkungen in dieser Auswahl.')
  })
})

describe('the exported file', () => {
  const session = { organizationId: 'org-1', userId: 'user_anna', name: 'Anna Berger', email: 'anna@example.test' } as never
  const issue = { number: 7, body: 'Fluchtweg im 2. OG kürzen.', assigneeName: 'Bernd Huber', dueOn: '2027-01-15' } as ProjectIssueView
  const page = (marks: ProjectMarkView[], issues: ProjectIssueView[], nextCursor: string | null = null) => ({ marks, issues, nextCursor })
  const exported = async () => {
    const file = await exportProjectProtocol(session, 'p1', { format: 'md', status: 'open', order: 'document' })
    return new TextDecoder().decode(file.bytes)
  }

  beforeEach(() => {
    listed.mockReset()
    audited.mockReset()
  })

  it('carries the points handed over from chats beside the marks of every page, and the audit event counts both', async () => {
    listed
      .mockResolvedValueOnce(page([mark({ body: 'Brandabschnitt prüfen.' })], [issue], 'next'))
      .mockResolvedValueOnce(page([mark({ documentId: 'doc_b', body: 'Höhenkote fehlt.' })], []))
    const text = await exported()
    for (const body of ['Fluchtweg im 2. OG kürzen.', 'Brandabschnitt prüfen.', 'Höhenkote fehlt.']) expect(text).toContain(body)
    expect(audited).toHaveBeenCalledWith(expect.objectContaining({ metadata: expect.objectContaining({ markCount: 2, issueCount: 1 }) }))
  })

  it('is not empty when a project has only points handed over from chats', async () => {
    listed.mockResolvedValue(page([], [issue]))
    const text = await exported()
    expect(text).toContain('Fluchtweg im 2. OG kürzen.')
    expect(text).toContain('Bernd Huber')
    expect(text).not.toContain('Keine Anmerkungen in dieser Auswahl.')
  })
})
