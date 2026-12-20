/**
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest'
import type { BcfComment, BcfTopicRead } from '@/lib/bcf/model'
import { readBcf } from '@/lib/bcf/read'
import { writeBcf } from '@/lib/bcf/write'
import type { DocumentAnnotationReplyRow } from '@/lib/db/schema/document-annotations'
import type { DirectoryPerson } from '@/lib/sharing/directory'
import { newsOf, topicOf } from './bcf-round-trip'
import type { AnnotationRecord } from './repository'
import { EMPTY_COMPONENTS, type ParsedViewpoint } from './viewpoint-wire'

const MARK = '7d0c1f4e-2a3b-4c5d-8e6f-000000000001'
const REPLY = '7d0c1f4e-2a3b-4c5d-8e6f-0000000000b1'
const VIEW = '7d0c1f4e-2a3b-4c5d-8e6f-0000000000a1'
const FOREIGN_TOPIC = '3f2504e0-4f89-11d3-9a0c-0305e82c3301'
const FOREIGN_COMMENT = '3f2504e0-4f89-11d3-9a0c-0305e82c33c1'
const BEAM = '1kTvXnbbzCWw8lcMd1dR4o'
const ANNA = 'user_anna'
const UPDATED = new Date('2026-12-01T09:30:00.250Z')

const people: ReadonlyMap<string, DirectoryPerson> = new Map([
  [ANNA, { userId: ANNA, email: 'anna@office.example', name: 'Anna' } as DirectoryPerson],
])

const view: ParsedViewpoint = {
  camera: { type: 'perspective', position: { x: 10, y: -20, z: 8 }, direction: { x: -0.4, y: 0.8, z: -0.3 }, up: { x: 0, y: 0, z: 1 }, aspectRatio: 16 / 9, fieldOfView: 60 },
  clippingPlanes: [{ location: { x: 0, y: 0, z: 3.2 }, direction: { x: 0, y: 0, z: 1 } }],
  components: { ...EMPTY_COMPONENTS, selection: [BEAM] },
  pin: null,
}

const reply = (values: Partial<DocumentAnnotationReplyRow>): DocumentAnnotationReplyRow =>
  ({
    id: REPLY,
    body: 'The bearing is in the next revision.',
    createdBy: ANNA,
    createdAt: new Date('2026-11-30T08:00:00Z'),
    editedAt: null,
    importedBy: null,
    sourceCommentGuid: null,
    sourceAuthor: null,
    sourceDate: null,
    ...values,
  }) as DocumentAnnotationReplyRow

const mark = (values: Partial<AnnotationRecord> = {}): AnnotationRecord =>
  ({
    id: MARK,
    number: 7,
    title: null,
    body: 'Bearing missing',
    kind: 'defect',
    status: 'open',
    assigneeUserId: ANNA,
    dueOn: '2026-12-11',
    createdBy: ANNA,
    createdAt: new Date('2026-11-29T10:00:00Z'),
    updatedAt: UPDATED,
    sourceTopicGuid: null,
    replies: [reply({})],
    ...values,
  }) as AnnotationRecord

const FILE = { ifcProject: '0YvctVUKr0kugbFTf53O9L', filename: 'structure.ifc', date: null }

function exported(record: AnnotationRecord, version: '2.1' | '3.0' = '2.1'): BcfTopicRead {
  const topic = topicOf(record, [{ guid: VIEW, view, snapshot: null }], people, FILE)
  const extensions = { topicTypes: [], topicStatuses: [], priorities: [], topicLabels: [], stages: [], users: [] }
  const read = readBcf(writeBcf({ projectId: 'p', projectName: 'Tower', topics: [topic], extensions }, version))
  expect(read.unread).toEqual([])
  expect(read.topics).toHaveLength(1)
  return read.topics[0]
}

const ourView = [{ id: VIEW, sourceGuid: null }]

describe('a mark through BCF and back', () => {
  it.each(['2.1', '3.0'] as const)('brings nothing new when our own %s export comes back', (version) => {
    const record = mark()
    const topic = exported(record, version)
    expect(topic.guid.toLowerCase()).toBe(MARK)
    expect(newsOf(topic, record, ourView)).toEqual({ comments: [], viewpoints: [], status: null })
  })

  it('gives an imported topic back under the author and date its own file had', () => {
    const written = new Date('2026-11-20T09:30:00Z')
    const topic = exported(mark({ sourceAuthor: 'max@other.example', sourceDate: written }))
    expect(topic.creationAuthor).toBe('max@other.example')
    expect(topic.creationDate?.toISOString()).toBe(written.toISOString())
  })

  it('brings exactly the comment and the later status a colleague added in their tool', () => {
    const record = mark()
    const topic = exported(record)
    const answer: BcfComment = {
      guid: FOREIGN_COMMENT,
      date: new Date('2026-12-02T14:00:00Z'),
      author: 'engineer@consultant.example',
      text: 'Fixed, bearing added.',
      modifiedDate: null,
      viewpointGuid: null,
      modifiedAuthor: null,
    }
    const news = newsOf(
      { ...topic, comments: [...topic.comments, answer], topicStatus: 'Closed', modifiedDate: new Date('2026-12-02T14:00:00Z') },
      record,
      ourView
    )
    expect(news.comments.map((comment) => comment.guid)).toEqual([FOREIGN_COMMENT])
    expect(news.viewpoints).toEqual([])
    expect(news.status).toEqual({ to: 'resolved' })
  })

  it('keeps our status when we changed it after the file did, and says what the file had', () => {
    const record = mark({ status: 'resolved', updatedAt: new Date('2026-12-03T08:00:00Z') })
    const topic = exported(mark())
    expect(newsOf({ ...topic, modifiedDate: new Date('2026-12-02T08:00:00Z') }, record, ourView).status).toEqual({ kept: 'Open' })
  })

  it('keeps an open mark open when the file closed the topic before our last change', () => {
    const topic = exported(mark())
    const closedEarlier = { ...topic, topicStatus: 'Closed', modifiedDate: new Date(UPDATED.getTime() - 60_000) }
    expect(newsOf(closedEarlier, mark(), ourView).status).toEqual({ kept: 'Closed' })
  })

  it('takes a closing whose only sign of being later is a newer comment', () => {
    const topic = exported(mark())
    const answer: BcfComment = { guid: FOREIGN_COMMENT, date: new Date(UPDATED.getTime() + 60_000), author: 'max@other.example', text: 'Fixed.', modifiedDate: null, modifiedAuthor: null, viewpointGuid: null }
    const closed = { ...topic, topicStatus: 'Closed', modifiedDate: new Date(UPDATED.getTime() - 60_000), comments: [...topic.comments, answer] }
    expect(newsOf(closed, mark(), ourView).status).toEqual({ to: 'resolved' })
  })

  it('never reopens a mark closed here, even when the file changed later', () => {
    const record = mark({ status: 'resolved', updatedAt: new Date('2026-12-02T08:00:00Z') })
    const topic = exported(mark())
    expect(newsOf({ ...topic, modifiedDate: new Date('2026-12-03T08:00:00Z') }, record, ourView).status).toEqual({ kept: 'Open' })
  })

  it('writes a topic and a comment that came in under the Guids they came with, and the original author and date', () => {
    const imported = mark({
      sourceTopicGuid: FOREIGN_TOPIC,
      replies: [
        reply({
          importedBy: ANNA,
          sourceCommentGuid: FOREIGN_COMMENT,
          sourceAuthor: 'engineer@consultant.example',
          sourceDate: new Date('2026-11-20T07:00:00Z'),
        }),
      ],
    })
    const topic = exported(imported)
    expect(topic.guid.toLowerCase()).toBe(FOREIGN_TOPIC)
    expect(topic.comments.map((comment) => [comment.guid.toLowerCase(), comment.author, comment.date?.toISOString()])).toEqual([
      [FOREIGN_COMMENT, 'engineer@consultant.example', '2026-11-20T07:00:00.000Z'],
    ])
    expect(newsOf(topic, imported, ourView)).toEqual({ comments: [], viewpoints: [], status: null })
  })

  it('names our people by email and our words for kind and status', () => {
    const topic = exported(mark({ kind: 'question', status: 'dismissed' }))
    expect([topic.topicType, topic.topicStatus, topic.assignedTo, topic.dueDate]).toEqual([
      'Question',
      'Dismissed',
      'anna@office.example',
      '2026-12-11T00:00:00Z',
    ])
  })

  it('never takes a proposed mark’s status from a file', () => {
    const topic = exported(mark())
    expect(newsOf({ ...topic, topicStatus: 'Closed', modifiedDate: new Date('2027-01-01T00:00:00Z') }, mark({ status: 'proposed' }), ourView).status).toBeNull()
  })
})
