import type { ProjectTopicPageView, ProjectTopicsView, ProjectTopicView, TopicMailView } from '@/lib/project-topics/project-topics-wire'
import type { TopicPageClient } from '@/features/mail-topics/components/topic-page'
import type { TopicsOverviewClient } from '@/features/mail-topics/components/topics-overview'
import { fixtureId } from '../inbound-mail/fixtures'

export const PROJECT_ID = 'p-dev-1'

const LOAD_TOPIC: ProjectTopicView = {
  id: fixtureId('topic:lastannahme'),
  name: 'Träger DG – Lastannahme',
  definition: 'Welche Lasten der Stahlträger über dem Dachgeschoss aufnehmen muss.',
  tags: ['A-201', 'S-101', 'DG'],
}
const PARKING_TOPIC: ProjectTopicView = { id: fixtureId('topic:stellplaetze'), name: 'Stellplätze Tiefgarage', definition: 'Wie viele Stellplätze die Behörde verlangt.', tags: ['UG'] }
const FIRE_TOPIC: ProjectTopicView = { id: fixtureId('topic:brandschutz'), name: 'Brandschutz Stiegenhaus', definition: null, tags: [] }

export const TOPICS: ProjectTopicsView = { topics: [FIRE_TOPIC, PARKING_TOPIC, LOAD_TOPIC], canEdit: true }

const structural = { id: fixtureId('party:structural'), name: 'Statik Weber', role: { key: 'structural' as const } }
const office = { id: fixtureId('party:office'), name: 'Huber Architektur', role: { key: 'internal' as const } }
const authority = { id: fixtureId('party:authority'), name: 'MA 37 – Baupolizei', role: { key: 'authority' as const } }

export const TOPIC_PAGE: ProjectTopicPageView = {
  topic: LOAD_TOPIC,
  mails: ([
    { entryId: fixtureId('entry:a1'), threadId: fixtureId('thread:beam'), documentId: fixtureId('doc:beam'), threadName: 'Träger DG', heading: '', sender: 'DI Petra Weber', party: structural, sentAt: '2026-09-18T08:10:00.000Z', via: 'thread' },
    { entryId: fixtureId('entry:a2'), threadId: fixtureId('thread:beam'), documentId: fixtureId('doc:beam'), threadName: 'Träger DG', heading: '', sender: 'Miriam Huber', party: office, sentAt: '2026-09-22T15:42:00.000Z', via: 'thread' },
    { entryId: fixtureId('entry:b1'), threadId: fixtureId('thread:stellplatz'), documentId: fixtureId('doc:stellplatz'), threadName: 'Stellplatznachweis', heading: '', sender: 'DI Petra Weber', party: structural, sentAt: '2026-10-09T09:05:00.000Z', via: 'mail' },
    { entryId: fixtureId('entry:a3'), threadId: fixtureId('thread:beam'), documentId: fixtureId('doc:beam'), threadName: 'Träger DG', heading: '', sender: 'Mag. Schober', party: authority, sentAt: '2026-10-14T07:12:00.000Z', via: 'thread' },
  ] satisfies TopicMailView[]).map((mail) => ({ ...mail, heading: `${mail.sentAt.slice(0, 10)} · ${mail.sender}` })),
  truncated: false,
  canEdit: true,
}

export const fixtureOverviewClient: TopicsOverviewClient = {
  list: async () => TOPICS,
  create: async (_projectId, values) => ({ id: fixtureId(`topic:${values.name}`), ...values }),
  update: async (_projectId, topicId, values) => ({ id: topicId, ...values }),
  remove: async () => undefined,
  merge: async () => LOAD_TOPIC,
}

export const fixtureTopicPageClient: TopicPageClient = {
  get: async () => TOPIC_PAGE,
  split: async (_projectId, _topicId, body) => ({ id: fixtureId(`topic:${body.name}`), name: body.name, definition: body.definition ?? null, tags: body.tags ?? [] }),
}
