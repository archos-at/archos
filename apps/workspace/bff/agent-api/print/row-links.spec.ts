/**
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest'
import { hitHref } from '@/features/search/lib/search-hrefs'
import { APP_ROUTE_URLS } from '@/lib/navigation/app-routes'
import { projectIssueHref } from '@/lib/project-issues/wire'
import type { SearchHit } from '@/lib/search/search-wire'
import { findOperation } from '../catalog'
import { fromOperationResult } from '../discovery-results'
import type { OperationInput } from '../dispatch'

type Row = Record<string, unknown>

const ORIGIN = 'https://archos.test'
const uuid = (digit: number, at = 0): string => `${String(digit).repeat(8)}-0000-4000-8000-${String(at).padStart(12, '0')}`
const PROJECT = uuid(1)

function read(name: string, body: unknown, input: OperationInput = {}): { text: string; json: Row } {
  const op = findOperation(name)
  if (!op) throw new Error(`no operation ${name}`)
  const answer = fromOperationResult(op, { status: 200, ok: true, body }, input, ORIGIN)
  const block = answer.content[0]
  return { text: block?.type === 'text' ? block.text : '', json: answer.structuredContent as Row }
}

const isAppRoute = (path: string): boolean =>
  APP_ROUTE_URLS.some((route) => new RegExp(`^${route.replace(/\[\w+\]/g, '[^/]+')}$`).test(path))

const linesFrom = (text: string, start: string): string[] => text.split('\n').filter((line) => line.startsWith(start))

const hit = (at: number, more: Row): Row => ({ id: uuid(at), shelf: 'project', projectId: PROJECT, projectName: 'House', ...more })
const documentHit = (at: number, more: Row = {}): Row => hit(at, { kind: 'document', name: `Plan ${at}.pdf`, uploadedAt: '2026-10-21T13:29:00.000Z', passage: null, ...more })

const HITS: readonly Row[] = [
  { kind: 'project', id: uuid(2), name: 'House', status: 'active', excerpt: null },
  documentHit(3, { passage: { text: 'escape route', page: 4 } }),
  documentHit(4),
  documentHit(5, { shelf: 'office_shelf', projectId: null }),
  documentHit(6, { shelf: 'personal', projectId: null }),
  hit(7, { kind: 'annotation', documentId: uuid(3), documentName: 'Plan 3.pdf', annotationKind: 'question', excerpt: 'Which door?' }),
  hit(8, { kind: 'annotation', shelf: 'personal', projectId: null, documentId: uuid(6), documentName: 'Plan 6.pdf', annotationKind: 'question', excerpt: 'Which wall?' }),
  hit(9, { kind: 'folder', name: 'Statics', excerpt: null }),
  hit(1, { kind: 'folder', shelf: 'office_shelf', projectId: null, name: 'Norms', excerpt: null }),
  { kind: 'conversation', id: 's_1', title: 'Doors', projectId: PROJECT, projectName: 'House', excerpt: null },
  { kind: 'conversation', id: 's_2', title: 'Walls', projectId: null, projectName: null, excerpt: null },
]

const searchBody = (hits: readonly Row[]) => ({
  sections: Object.fromEntries([...new Set(hits.map(({ kind }) => String(kind)))].map((kind) => [kind, { hits: hits.filter((each) => each.kind === kind), total: 1, nextCursor: null }])),
})

const searchHits = (json: Row): Row[] => Object.values(json.sections as Record<string, { hits: Row[] }>).flatMap(({ hits }) => hits)

function appHref(each: Row): string {
  const found = each as unknown as SearchHit
  return hitHref(found.kind === 'document' && found.passage ? { ...found, passage: { ...found.passage, text: '' } } : found)
}

describe('the link of a search hit', () => {
  it('opens what the search page of the app opens, for every kind on every shelf', () => {
    const linked = searchHits(read('workspace-search', searchBody(HITS)).json)
    expect(linked.length).toBe(HITS.length)
    for (const each of linked) {
      expect(each.url, String(each.kind)).toBe(`${ORIGIN}${appHref(each)}`)
      expect(isAppRoute(new URL(String(each.url)).pathname), String(each.url)).toBe(true)
    }
  })

  it('is said once per kind of hit when what a row prints makes the link', () => {
    const documents = Array.from({ length: 12 }, (_, at) => documentHit(3, { id: uuid(3, at), name: `Plan ${at}.pdf`, passage: { text: `door ${at}`, page: at + 1 } }))
    const { text } = read('workspace-search', searchBody([HITS[0] as Row, ...documents]))
    expect(linesFrom(text, 'Open one')).toEqual([
      `Open one (project): ${ORIGIN}/app/projects/<id>/chat`,
      `Open one (document): ${ORIGIN}/app/projects/<projectId>/files?doc=<id>&page=<page>`,
    ])
    expect(text).not.toContain('| url')
  })

  it('stands in the row when nothing printed tells which shelf a hit is on', () => {
    const { text } = read('workspace-search', searchBody([documentHit(5, { shelf: 'office_shelf', projectId: null }), documentHit(6, { shelf: 'personal', projectId: null })]))
    expect(text).toContain(`${ORIGIN}/app/office-shelf?doc=${uuid(5)}`)
    expect(text).toContain(`${ORIGIN}/app/personal-shelf?doc=${uuid(6)}`)
    expect(text).not.toContain('Open one')
  })
})

const issue = (at: number) => ({ id: uuid(2, at), projectId: PROJECT, number: at, body: `Issue ${at}`, status: 'open', createdAt: '2026-10-21T13:29:00.000Z' })
const mark = (at: number) => ({ id: uuid(3, at), documentId: uuid(4, at), documentName: `Plan ${at}.pdf`, number: at, page: 1, kind: 'defect', body: `Mark ${at}`, status: 'open', createdAt: '2026-10-21T13:29:00.000Z' })
const inProject = { params: { id: PROJECT } }
const listed = (of: Row, projectId: string | null = PROJECT): Row => ({ ...of, projectId, projectName: projectId && 'House' })
const issueList = (marks: readonly Row[], issues: readonly Row[] = []) => ({ marks, issues, nextCursor: null, total: marks.length + issues.length })
const issueUrl = (id: string): string => `${ORIGIN}${projectIssueHref(PROJECT, id)}`
const markUrl = (documentId: string, id: string): string => `${ORIGIN}/app/projects/${PROJECT}/files?doc=${documentId}&review=1&mark=${id}`

describe('the link of an issue', () => {
  it('opens the issue itself, or the mark on its document', () => {
    const { text, json } = read('project-annotation-list', issueList([mark(1), mark(2), mark(3)].map((each) => listed(each)), [issue(1), issue(2)].map((each) => listed(each))), { query: { projectId: PROJECT } })
    expect((json.issues as Row[]).map(({ url }) => url)).toEqual([issueUrl(uuid(2, 1)), issueUrl(uuid(2, 2))])
    expect((json.marks as Row[])[0]?.url).toBe(markUrl(uuid(4, 1), uuid(3, 1)))
    const ofProject = (url: string): string => url.replace(PROJECT, '<projectId>')
    expect(linesFrom(text, 'Open one')).toEqual([
      `Open one (without documentId): ${ofProject(issueUrl('ISSUE')).replace('ISSUE', '<id>')}`,
      `Open one (with documentId): ${ofProject(markUrl('<documentId>', '<id>'))}`,
    ])
  })

  it('is missing for a mark in no project until its row names the shelf', () => {
    const urlOf = (row: Row): unknown => (read('project-annotation-list', issueList([row])).json.marks as Row[])[0]?.url
    expect(urlOf(listed(mark(1), null))).toBeUndefined()
    expect(urlOf({ ...listed(mark(1), null), shelf: 'office_shelf' })).toBe(`${ORIGIN}/app/office-shelf?doc=${uuid(4, 1)}&review=1&mark=${uuid(3, 1)}`)
  })

  it('stands whole under one issue', () => {
    expect(read('project-issue-get', { issue: issue(1), canChange: true, replies: [], answer: null, answerWithheld: false, chat: null }, inProject).text).toContain(`Open it: ${issueUrl(uuid(2, 1))}`)
  })

  it('opens the mark in the list of one document, alone and after a change, once the answer names its project or shelf', () => {
    const inHouse = { ...mark(1), projectId: PROJECT, shelf: 'project' }
    const { text, json } = read('annotation-list', { annotations: [inHouse, { ...inHouse, id: uuid(3, 2) }], canAnnotate: true }, { params: { id: uuid(4, 1) } })
    expect((json.annotations as Row[])[0]?.url).toBe(markUrl(uuid(4, 1), uuid(3, 1)))
    expect(text).toContain(`Open one: ${markUrl('DOC', 'MARK').replace(PROJECT, '<projectId>').replace('DOC', '<documentId>').replace('MARK', '<id>')}`)
    const urlOf = (annotation: Row): unknown => (read('annotation-get', { annotation }).json.annotation as Row).url
    expect(urlOf(inHouse)).toBe(markUrl(uuid(4, 1), uuid(3, 1)))
    expect(urlOf({ ...mark(1), projectId: null, shelf: 'personal' })).toBe(`${ORIGIN}/app/personal-shelf?doc=${uuid(4, 1)}&review=1&mark=${uuid(3, 1)}`)
  })

  it('is missing where the answer does not say which project the document is in', () => {
    const { json } = read('annotation-list', { annotations: [mark(1)], marks: [mark(1)] }, { params: { id: uuid(4, 1) } })
    expect(JSON.stringify(json)).not.toContain('"url"')
  })
})

const inboxItem = (at: number, type: string, href: string | null) => ({ id: uuid(5, at), type, state: 'unread', resourceType: 'document', resourceId: uuid(4, at), projectId: PROJECT, projectName: 'House', subject: `Subject ${at}`, href, updatedAt: '2026-10-21T13:29:00.000Z' })

describe('the link of an inbox item', () => {
  const inside = `/app/projects/${PROJECT}/files?doc=${uuid(4, 1)}&review=1&mark=${uuid(3, 1)}`

  it('is the page the inbox opens, in its row, and no longer a field that is not shown', () => {
    const { text, json } = read('inbox-list', { items: [inboxItem(1, 'mention', inside), inboxItem(2, 'mention', '/app/organization/storage'), inboxItem(3, 'mention', null)], pending: 2, counts: {}, nextCursor: null })
    expect((json.items as Row[]).map(({ url }) => url)).toEqual([`${ORIGIN}${inside}`, `${ORIGIN}/app/organization/storage`, undefined])
    expect(text).toContain(`${ORIGIN}${inside}`)
    expect(text).not.toMatch(/Not shown: .*\bhref\b/)
  })

  it('is never made from an address outside the app', () => {
    const { json } = read('inbox-list', { items: [inboxItem(1, 'mention', 'https://elsewhere.test/app/'), inboxItem(2, 'mention', '//elsewhere.test')], nextCursor: null })
    expect((json.items as Row[]).every((item) => !('url' in item))).toBe(true)
  })
})

describe('project names that only come close', () => {
  it('are shown with the note, as rows that open', () => {
    const near = { id: PROJECT, name: 'Corner House', status: 'active', projectName: null, siteAddress: null, createdAt: '2026-10-21T13:28:00.000Z' }
    const { text } = read('project-list', { result: [], note: 'No project name contains "Cornr". These names are similar, not matches.', similar: [near, { ...near, id: uuid(2), name: 'Corner Shop' }] })
    expect(text).toMatch(/^No project name contains "Cornr"\. These names are similar, not matches\./)
    expect(text).toContain('id | name')
    expect(text).toContain('Corner Shop')
    expect(text).toContain(`Open one: ${ORIGIN}/app/projects/<id>/chat`)
    expect(text).not.toContain('No projects.')
  })
})
