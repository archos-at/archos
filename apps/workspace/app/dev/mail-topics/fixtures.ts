import type { ProjectTopicPageView, ProjectTopicsView, ProjectTopicView, TopicAgreementView, TopicMailView } from '@/lib/project-topics/project-topics-wire'
import type { AgreementClient } from '@/features/mail-topics/components/topic-agreements'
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

const MAILS = ([
  { entryId: fixtureId('entry:a1'), threadId: fixtureId('thread:beam'), documentId: fixtureId('doc:beam'), threadName: 'Träger DG', heading: '', sender: 'DI Petra Weber', party: structural, sentAt: '2026-09-18T08:10:00.000Z', via: 'thread' },
  { entryId: fixtureId('entry:a2'), threadId: fixtureId('thread:beam'), documentId: fixtureId('doc:beam'), threadName: 'Träger DG', heading: '', sender: 'Miriam Huber', party: office, sentAt: '2026-09-22T15:42:00.000Z', via: 'thread' },
  { entryId: fixtureId('entry:b1'), threadId: fixtureId('thread:stellplatz'), documentId: fixtureId('doc:stellplatz'), threadName: 'Stellplatznachweis', heading: '', sender: 'DI Petra Weber', party: structural, sentAt: '2026-10-09T09:05:00.000Z', via: 'mail' },
  { entryId: fixtureId('entry:a3'), threadId: fixtureId('thread:beam'), documentId: fixtureId('doc:beam'), threadName: 'Träger DG', heading: '', sender: 'Mag. Schober', party: authority, sentAt: '2026-10-14T07:12:00.000Z', via: 'thread' },
] satisfies TopicMailView[]).map((mail) => ({ ...mail, heading: `${mail.sentAt.slice(0, 10)} · ${mail.sender}` }))

const MAIL_TEXTS: Record<string, string> = {
  [fixtureId('entry:a1')]: 'Sehr geehrte Frau Huber,\n\nfür den Träger über dem Dachgeschoss setzen wir eine Nutzlast von 3,5 kN/m² an.\n\nMit freundlichen Grüßen\nPetra Weber',
  [fixtureId('entry:a2')]: 'Liebe Frau Weber,\n\nwie besprochen: Wir bestätigen die Erhöhung auf 5,0 kN/m² inkl. Dachbegrünung; das Profil HEB 300 bleibt.\n\nBeste Grüße\nMiriam Huber',
  [fixtureId('entry:b1')]: 'Anbei der Stellplatznachweis; die Tiefgaragendecke trägt den Träger DG mit.',
  [fixtureId('entry:a3')]: 'Sehr geehrte Damen und Herren,\n\ndie Lastannahme von 5,0 kN/m² ist für die Einreichung ausreichend nachgewiesen.\n\nMag. Schober',
}

const mailOf = (index: number): TopicAgreementView['mail'] => {
  const { via: _via, ...mail } = MAILS[index]!
  return { ...mail, removed: false }
}
const at = (iso: string) => ({ at: iso })

const AGREED: TopicAgreementView = {
  id: fixtureId('agreement:current'),
  quote: 'Wir bestätigen die Erhöhung auf 5,0 kN/m² inkl. Dachbegrünung; das Profil HEB 300 bleibt.',
  status: 'agreed',
  superseded: false,
  mail: mailOf(1),
  marked: { userId: 'user-huber', name: 'Miriam Huber', ...at('2026-09-23T08:00:00.000Z') },
  confirmed: { userId: 'user-huber', name: 'Miriam Huber', ...at('2026-09-23T08:00:00.000Z') },
  revoked: null,
}
const PROPOSED: TopicAgreementView = {
  id: fixtureId('agreement:proposed'),
  quote: 'die Lastannahme von 5,0 kN/m² ist für die Einreichung ausreichend nachgewiesen.',
  status: 'proposed',
  superseded: false,
  mail: mailOf(3),
  marked: { userId: 'user-leitner', name: 'Jonas Leitner', ...at('2026-10-14T09:30:00.000Z') },
  confirmed: null,
  revoked: null,
}
const EARLIER: TopicAgreementView = {
  id: fixtureId('agreement:earlier'),
  quote: 'für den Träger über dem Dachgeschoss setzen wir eine Nutzlast von 3,5 kN/m² an.',
  status: 'agreed',
  superseded: true,
  mail: mailOf(0),
  marked: { userId: 'user-leitner', name: 'Jonas Leitner', ...at('2026-09-18T10:00:00.000Z') },
  confirmed: { userId: 'user-leitner', name: 'Jonas Leitner', ...at('2026-09-18T10:00:00.000Z') },
  revoked: null,
}

export const TOPIC_PAGE: ProjectTopicPageView = {
  topic: LOAD_TOPIC,
  mails: MAILS,
  truncated: false,
  canEdit: true,
  agreements: { current: AGREED, all: [PROPOSED, AGREED, EARLIER], canRevokeAgreed: true },
}

export const TOPIC_PAGE_UNAGREED: ProjectTopicPageView = {
  ...TOPIC_PAGE,
  agreements: { current: null, all: [], canRevokeAgreed: false },
}

export const fixtureAgreementClient: AgreementClient = {
  mailText: async (_projectId, _topicId, entryId) => ({ entryId, heading: '', sentAt: '2026-10-14T07:12:00.000Z', text: MAIL_TEXTS[entryId] ?? '' }),
  mark: async () => undefined,
  confirm: async () => undefined,
  revoke: async () => undefined,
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
