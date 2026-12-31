import { placeOfItem, type InboxPlace } from '@/lib/inbox/inbox-state'
import { applyPushPreferencesPatch, DEFAULT_PUSH_PREFERENCES, type PushPreferences, type PushPreferencesPatch } from '@/lib/inbox/push-categories'
import { matterKeyOf } from '@/lib/inbox/inbox-matter'
import { pushCategoryOf } from '@/lib/inbox/push-policy'
import type { InboxItemView, WaitingOnView } from '@/lib/inbox/types'
import type { ProposalResponse } from '@/lib/proposals/types'
import { MENTIONABLE, VIEWER_ID, markThread, replyToMark, withProjects } from './inbox-rows'
import { a1SheetPdf } from './a1-sheet'
import { MIXED_SUMMARY } from './upload-batches'
import { PRODUCT_NAME } from '@/lib/brand'

const now = Date.now()

const ago = (minutes: number): string => new Date(now - minutes * 60_000).toISOString()

const NORM_PROPOSAL_ID = '0b7c8f5e-1d1e-4c39-9d2c-3f0f6c1a2b3c'

export function normProposal(status: 'proposed' | 'applied' | 'dismissed'): ProposalResponse {
  const decided = status !== 'proposed'
  return {
    proposal: {
      id: NORM_PROPOSAL_ID,
      kind: 'office_shelf_norm',
      projectId: 'p1',
      status,
      proposedByKind: 'person',
      onBehalfOf: 'u-anna',
      onBehalfOfName: 'Anna Berger',
      originConversationId: null,
      originMessageId: null,
      createdAt: ago(110),
      decidedBy: decided ? VIEWER_ID : null,
      decidedByName: decided ? 'Miriam Hofer' : null,
      decidedAt: decided ? new Date().toISOString() : null,
      results: status === 'applied' ? [{ label: 'ÖNORM B 2320', ok: true }] : null,
      canDecide: !decided,
      payload: {
        documents: [
          { id: '5c1d2e3f-4a5b-4c6d-8e7f-9a0b1c2d3e4f', name: 'OENORM_B_2320_2017.pdf', designation: 'ÖNORM B 2320', editionLabel: '2017-09-15' },
        ],
      },
    },
  }
}

export const ITEMS: InboxItemView[] = [
  {
    id: 'i0',
    type: 'feedback.submitted',
    state: 'unread',
    archived: false,
    read: false,
    actionable: false,
    resourceType: 'product_feedback',
    resourceId: 'f1',
    anchorId: null,
    actorName: 'Maria Huber',
    actorUserId: 'u-maria',
    count: 1,
    href: '/app/platform/feedback?report=f1',
    subject: 'Architekturbüro Nord',
    related: null,
    excerpt: 'Beim Hochladen eines 80-MB-Plans bleibt der Fortschritt bei 99 % stehen, auch nach 10 Minuten.',
    mentions: [],
    variant: null,
    answerIn: null,
    createdAt: ago(4),
    updatedAt: ago(4),
  },
  {
    id: 'i1',
    type: 'mention.requested',
    state: 'unread',
    archived: false,
    read: false,
    actionable: true,
    resourceType: 'conversation',
    resourceId: 'c1',
    anchorId: 'm-9',
    actorName: 'Anna Weber',
    actorUserId: 'u-anna',
    count: 1,
    href: '/app/projects/p1/chat?session=c1#m-9',
    subject: 'Atrium – Rauchabschnitte GK 4',
    related: null,
    excerpt:
      'Ist die Annahme richtig, dass das Atrium als eigener Brandabschnitt geführt wird? Dann bräuchten wir die Entrauchung im Kern.',
    mentions: [],
    variant: null,
    answerIn: null,
    createdAt: ago(18),
    updatedAt: ago(18),
  },
  {
    id: 'i2',
    type: 'conversation.activity',
    state: 'unread',
    archived: false,
    read: false,
    actionable: false,
    resourceType: 'conversation',
    resourceId: 'c2',
    anchorId: null,
    actorName: 'Markus Hofer',
    actorUserId: 'u-markus',
    count: 3,
    href: '/app/projects/p1/chat?session=c2',
    subject: 'Fluchtwegbreiten Bauteil Nord',
    related: null,
    excerpt: 'Die 1,20 m halten wir ein, aber der Treppenlauf im Kern B ist noch offen.',
    mentions: [],
    variant: null,
    answerIn: null,
    createdAt: ago(52),
    updatedAt: ago(52),
  },
  {
    id: 'i3',
    type: 'conversation.shared_with_you',
    state: 'read',
    archived: false,
    read: true,
    actionable: false,
    resourceType: 'conversation',
    resourceId: 'c3',
    anchorId: null,
    actorName: 'Sabine Gruber',
    actorUserId: 'u-sabine',
    count: 1,
    href: '/app/projects/p1/chat?session=c3',
    subject: 'Stellplatznachweis Wohnbau Nord',
    related: null,
    excerpt: null,
    mentions: [],
    variant: null,
    answerIn: null,
    createdAt: ago(320),
    updatedAt: ago(320),
  },
  {
    id: 'i4',
    type: 'mention.requested',
    state: 'resolved',
    archived: false,
    read: true,
    actionable: true,
    resourceType: 'conversation',
    resourceId: 'c4',
    anchorId: 'm-4',
    actorName: 'Markus Hofer',
    actorUserId: 'u-markus',
    count: 1,
    href: '/app/projects/p1/chat?session=c4#m-4',
    subject: 'Barrierefreiheit Zugang Ost',
    related: null,
    excerpt: 'Passt so – die Rampe bleibt bei 6 %.',
    mentions: [],
    variant: null,
    answerIn: null,
    createdAt: ago(1_500),
    updatedAt: ago(900),
  },
  {
    id: 'i5',
    type: 'mention.answered',
    state: 'read',
    archived: false,
    read: true,
    actionable: false,
    resourceType: 'conversation',
    resourceId: 'c5',
    anchorId: 'm-12',
    actorName: null,
    actorUserId: null,
    count: 1,
    href: '/app/projects/p1/chat?session=c5#m-12',
    subject: null,
    related: null,
    excerpt: null,
    mentions: [],
    variant: null,
    answerIn: null,
    createdAt: ago(2_600),
    updatedAt: ago(2_600),
  },
  {
    id: 'i5n',
    type: 'base_knowledge.new_edition',
    state: 'unread',
    archived: false,
    read: false,
    actionable: true,
    resourceType: 'organization',
    resourceId: 'org-1',
    anchorId: 'önorm b 1600@2023-02-01',
    actorName: null,
    actorUserId: null,
    count: 1,
    href: '/app/base-knowledge?entry=edition_oenorm-b-1600',
    subject: 'ÖNORM B 1600:2017',
    related: '2023-02-01',
    via: 'OIB-RL 4 2023',
    excerpt: 'Wohnbau Seestadt Baufeld D12, Dachausbau Mollardgasse',
    mentions: [],
    variant: 'via',
    answerIn: null,
    createdAt: ago(90),
    updatedAt: ago(90),
  },
  {
    id: 'i-norm-suggested',
    type: 'office_shelf.norm_suggested',
    state: 'unread',
    archived: false,
    read: false,
    actionable: true,
    resourceType: 'project',
    resourceId: 'p1',
    anchorId: NORM_PROPOSAL_ID,
    actorName: 'Anna Berger',
    actorUserId: 'u-anna',
    count: 1,
    href: '/app/projects/p1/files?folder=f-normen',
    subject: 'Wohnanlage Linzer Straße',
    related: null,
    excerpt: 'ÖNORM B 2320',
    mentions: [],
    variant: null,
    answerIn: null,
    createdAt: ago(110),
    updatedAt: ago(110),
  },
  {
    id: 'i5a',
    type: 'storage.quota_warning',
    state: 'unread',
    archived: false,
    read: false,
    actionable: false,
    resourceType: 'organization',
    resourceId: 'org-1',
    anchorId: '80',
    actorName: null,
    actorUserId: null,
    count: 1,
    href: '/app/organization/storage',
    subject: '82%',
    related: null,
    excerpt: null,
    mentions: [],
    variant: null,
    answerIn: null,
    createdAt: ago(140),
    updatedAt: ago(140),
  },
  {
    id: 'i5b',
    type: 'conversation.activity',
    state: 'read',
    archived: false,
    read: true,
    actionable: false,
    resourceType: 'conversation',
    resourceId: 'c5b',
    anchorId: null,
    actorName: 'Anna Weber',
    actorUserId: 'u-anna',
    count: 0,
    href: '/app/projects/p1/chat?session=c5b',
    subject: 'Abstandsflächen Bauteil Süd',
    related: null,
    excerpt: null,
    mentions: [],
    variant: null,
    answerIn: null,
    createdAt: ago(2_900),
    updatedAt: ago(2_050),
  },
  {
    id: 'i5c',
    type: 'conversation.summarized' as unknown as InboxItemView['type'],
    state: 'read',
    archived: false,
    read: true,
    actionable: false,
    resourceType: 'conversation',
    resourceId: 'c5c',
    anchorId: null,
    actorName: PRODUCT_NAME,
    actorUserId: null,
    count: 1,
    href: '/app/projects/p1/chat?session=c5c',
    subject: 'Brandschutzkonzept Bauteil West',
    related: null,
    excerpt: null,
    mentions: [],
    variant: null,
    answerIn: null,
    createdAt: ago(3_400),
    updatedAt: ago(3_400),
  },
  {
    id: 'i6',
    type: 'conversation.activity',
    state: 'inert',
    archived: false,
    read: true,
    actionable: false,
    resourceType: 'conversation',
    resourceId: 'c6',
    anchorId: null,
    actorName: 'Klaus Berger',
    actorUserId: 'u-klaus',
    count: 2,
    href: null,
    subject: null,
    related: null,
    excerpt: null,
    mentions: [],
    variant: null,
    answerIn: null,
    createdAt: ago(4_100),
    updatedAt: ago(4_100),
  },
  {
    id: 'i-revision',
    type: 'document.new_revision',
    state: 'unread',
    archived: false,
    read: false,
    actionable: false,
    resourceType: 'document',
    resourceId: 'd-eg-c',
    anchorId: 'd-eg-b',
    actorName: 'Sabine Gruber',
    actorUserId: 'u-sabine',
    count: 1,
    href: '/app/projects/p1/files?doc=d-eg-c',
    subject: 'Grundriss EG Index B',
    related: 'Grundriss EG Index C',
    excerpt: 'Die Tür zum Technikraum wurde verschoben, die Wandstärke im Kern von 25 auf 30 cm erhöht.',
    mentions: [],
    variant: 'marks_earlier',
    openMarks: 4,
    marksRevision: null,
    answerIn: null,
    createdAt: ago(9),
    updatedAt: ago(9),
  },
  {
    id: 'i-server-newer',
    type: 'file_server.newer_state',
    state: 'unread',
    archived: false,
    read: false,
    actionable: false,
    resourceType: 'project',
    resourceId: 'p1',
    anchorId: 'p1:newer',
    actorName: null,
    actorUserId: null,
    count: 1,
    href: '/app/projects/p1/files',
    subject: 'Lindengasse 12',
    related: null,
    excerpt: 'LG12_AP_EG_Grundriss_Index_D.pdf, Protokoll 14.pdf',
    mentions: [],
    variant: null,
    openMarks: null,
    marksRevision: null,
    answerIn: null,
    createdAt: ago(14),
    updatedAt: ago(14),
  },
  {
    id: 'i-revision-marks',
    type: 'document.new_revision',
    state: 'read',
    archived: false,
    read: true,
    actionable: false,
    resourceType: 'document',
    resourceId: 'd-schnitt',
    anchorId: 'v-schnitt-3',
    actorName: 'Jakob Huber',
    actorUserId: 'u-jakob',
    count: 0,
    href: '/app/projects/p1/files?doc=d-schnitt',
    subject: 'Schnitt A-A',
    related: null,
    excerpt: null,
    mentions: [],
    variant: 'marks',
    openMarks: 3,
    marksRevision: 2,
    answerIn: null,
    createdAt: ago(55),
    updatedAt: ago(55),
  },
  {
    id: 'i-quarantined',
    type: 'document.quarantined',
    state: 'unread',
    archived: false,
    read: false,
    actionable: true,
    resourceType: 'organization',
    resourceId: 'org-1',
    anchorId: null,
    actorName: 'Sabine Gruber',
    actorUserId: 'u-sabine',
    count: 3,
    href: '/app/organization/quarantine',
    subject: 'Lohnzettel_März_2026.pdf',
    related: null,
    excerpt: null,
    mentions: [],
    variant: 'iban',
    answerIn: null,
    createdAt: ago(11),
    updatedAt: ago(11),
  },
  {
    id: 'i-release-requested',
    type: 'document.release_requested',
    state: 'unread',
    archived: false,
    read: false,
    actionable: true,
    resourceType: 'organization',
    resourceId: 'org-1',
    anchorId: 'd-scan',
    actorName: 'Lukas Berger',
    actorUserId: 'u-lukas',
    count: 1,
    href: '/app/organization/quarantine',
    subject: 'Scan_Bauakt_1987.pdf',
    related: null,
    excerpt: null,
    mentions: [],
    variant: 'transcript',
    answerIn: null,
    createdAt: ago(13),
    updatedAt: ago(13),
  },
  {
    id: 'i-agent-failed',
    type: 'agent.work_failed',
    state: 'unread',
    archived: false,
    read: false,
    actionable: false,
    resourceType: 'document',
    resourceId: 'd-eg-c',
    anchorId: 'mark-4',
    actorName: null,
    actorUserId: null,
    count: 1,
    href: '/app/projects/p1/files?doc=d-eg-c&review=1&mark=mark-4',
    subject: 'Grundriss EG',
    related: '4',
    excerpt: 'Türbreite zum Technikraum prüfen',
    mentions: [],
    variant: 'budget',
    answerIn: null,
    createdAt: ago(3),
    updatedAt: ago(3),
  },
  {
    id: 'i-agent-asks',
    type: 'agent.asks_you',
    state: 'unread',
    archived: false,
    read: false,
    actionable: true,
    resourceType: 'document',
    resourceId: 'd-schnitt',
    anchorId: 'mark-7',
    actorName: null,
    actorUserId: null,
    count: 1,
    href: '/app/projects/p1/files?doc=d-schnitt&review=1&mark=mark-7',
    subject: 'Schnitt A-A',
    related: '7',
    excerpt: 'Gilt für die Brüstung die Höhe ab Fertigfußboden oder ab Rohdecke?',
    mentions: [],
    variant: null,
    answerIn: 'review',
    createdAt: ago(5),
    updatedAt: ago(5),
  },
  {
    id: 'i-agent-done',
    type: 'agent.work_done',
    state: 'read',
    archived: false,
    read: true,
    actionable: false,
    resourceType: 'document',
    resourceId: 'd-eg-c',
    anchorId: 'mark-2',
    actorName: null,
    actorUserId: null,
    count: 0,
    href: '/app/projects/p1/files?doc=d-eg-c&review=1&mark=mark-2',
    subject: 'Grundriss EG',
    related: '2',
    excerpt: 'Fluchtweglänge im Kern B nachweisen',
    mentions: [],
    variant: null,
    answerIn: null,
    createdAt: ago(40),
    updatedAt: ago(40),
  },
  {
    id: 'i-mark-assigned',
    type: 'annotation.assigned_to_you',
    state: 'unread',
    archived: false,
    read: false,
    actionable: true,
    resourceType: 'document',
    resourceId: 'd-eg-c',
    anchorId: 'mark-9',
    actorName: 'Anna Weber',
    actorUserId: 'u-anna',
    count: 1,
    href: '/app/projects/p1/files?doc=d-eg-c&review=1&mark=mark-9',
    subject: 'Grundriss EG',
    related: '9',
    excerpt: 'Brandschutztür T30 zum Stiegenhaus fehlt in der Legende.',
    mentions: [],
    variant: null,
    dueOn: '2026-10-24',
    answerIn: 'row',
    createdAt: ago(7),
    updatedAt: ago(7),
  },
  {
    id: 'i-mark-due-soon',
    type: 'annotation.assigned_to_you',
    state: 'unread',
    archived: false,
    read: false,
    actionable: true,
    resourceType: 'document',
    resourceId: 'd-eg-c',
    anchorId: 'mark-11',
    actorName: null,
    actorUserId: null,
    count: 2,
    href: '/app/projects/p1/files?doc=d-eg-c&review=1&mark=mark-11',
    subject: 'Grundriss EG',
    related: '11',
    excerpt: 'Fluchtwegbreite im Gang nachweisen.',
    mentions: [],
    variant: 'due_soon',
    dueOn: '2026-10-18',
    answerIn: 'row',
    createdAt: ago(600),
    updatedAt: ago(3),
  },
  {
    id: 'i-mark-overdue',
    type: 'annotation.assigned_to_you',
    state: 'unread',
    archived: false,
    read: false,
    actionable: true,
    resourceType: 'document',
    resourceId: 'd-schnitt',
    anchorId: 'mark-2',
    actorName: null,
    actorUserId: null,
    count: 3,
    href: '/app/projects/p1/files?doc=d-schnitt&review=1&mark=mark-2',
    subject: 'Schnitt A-A',
    related: '2',
    excerpt: 'Brüstungshöhe im 2. OG unter 1,00 m.',
    mentions: [],
    variant: 'overdue',
    dueOn: '2026-10-15',
    answerIn: 'row',
    createdAt: ago(4000),
    updatedAt: ago(4),
  },
  {
    id: 'i-mark-redated',
    type: 'annotation.assigned_to_you',
    state: 'read',
    archived: false,
    read: true,
    actionable: true,
    resourceType: 'document',
    resourceId: 'd-eg-c',
    anchorId: 'mark-12',
    actorName: 'Anna Weber',
    actorUserId: 'u-anna',
    count: 0,
    href: '/app/projects/p1/files?doc=d-eg-c&review=1&mark=mark-12',
    subject: 'Grundriss EG',
    related: '12',
    excerpt: 'Schachtquerschnitt mit der Haustechnik abstimmen.',
    mentions: [],
    variant: 'due',
    dueOn: '2026-10-31',
    answerIn: 'row',
    createdAt: ago(300),
    updatedAt: ago(40),
  },
  {
    id: 'i-mark-mentioned',
    type: 'annotation.mentioned',
    state: 'unread',
    archived: false,
    read: false,
    actionable: true,
    resourceType: 'document',
    resourceId: 'd-eg-c',
    anchorId: 'mark-11',
    actorName: 'Jakob Huber',
    actorUserId: 'u-jakob',
    count: 1,
    href: '/app/projects/p1/files?doc=d-eg-c&review=1&mark=mark-11',
    subject: 'Grundriss EG',
    related: '11',
    excerpt: '@Miriam Hofer passt die Brüstungshöhe im Zimmer 1 zur Einreichung?',
    mentions: [{ targetId: VIEWER_ID, display: 'Miriam Hofer' }],
    variant: null,
    answerIn: 'row',
    pilotiWakes: true,
    createdAt: ago(3),
    updatedAt: ago(3),
  },
  {
    id: 'i-mark-activity',
    type: 'annotation.activity',
    state: 'unread',
    archived: false,
    read: false,
    actionable: false,
    resourceType: 'document',
    resourceId: 'd-schnitt',
    anchorId: 'mark-3',
    actorName: 'Markus Hofer',
    actorUserId: 'u-markus',
    count: 2,
    href: '/app/projects/p1/files?doc=d-schnitt&review=1&mark=mark-3',
    subject: 'Schnitt A-A',
    related: '3',
    excerpt: 'Passt, die Brüstung ist mit 1,00 m ab FFB eingetragen.',
    mentions: [],
    variant: 'reply',
    answerIn: null,
    createdAt: ago(30),
    updatedAt: ago(14),
  },
  {
    id: 'i-marks-set',
    type: 'annotation.activity',
    state: 'unread',
    archived: false,
    read: false,
    actionable: false,
    resourceType: 'document',
    resourceId: 'd-grundriss',
    anchorId: 'mark-15',
    actorName: 'Anna Weber',
    actorUserId: 'u-anna',
    count: 15,
    href: '/app/projects/p1/files?doc=d-grundriss&review=1&mark=mark-15',
    subject: 'Grundriss EG',
    related: '15',
    excerpt: 'Fluchtwegbreite im Stiegenhaus mit 1,20 m kotieren.',
    mentions: [],
    variant: 'created',
    answerIn: null,
    createdAt: ago(48),
    updatedAt: ago(9),
  },
  {
    id: 'i-marks-taken-over',
    type: 'annotation.activity',
    state: 'read',
    archived: false,
    read: true,
    actionable: false,
    resourceType: 'document',
    resourceId: 'd-schnitt',
    anchorId: 'mark-8',
    actorName: 'Markus Hofer',
    actorUserId: 'u-markus',
    count: 3,
    href: '/app/projects/p1/files?doc=d-schnitt&review=1&mark=mark-8',
    subject: 'Schnitt A-A',
    related: '8',
    excerpt: 'Brüstungshöhe im Schnitt nicht kotiert (OIB-RL 4, Pkt. 4.2).',
    mentions: [],
    variant: 'created_piloti',
    answerIn: null,
    createdAt: ago(200),
    updatedAt: ago(180),
  },
  {
    id: 'i-agent-proposal',
    type: 'agent.proposal_waiting',
    state: 'unread',
    archived: false,
    read: false,
    actionable: true,
    resourceType: 'project',
    resourceId: 'p1',
    anchorId: 'prop-1',
    actorName: null,
    actorUserId: null,
    count: 1,
    href: '/app/projects/p1/files',
    subject: null,
    related: null,
    excerpt: 'Grundriss EG.pdf, Schnitt A-A.pdf +3',
    mentions: [],
    variant: 'move',
    proposal: { operation: null, service: null, names: ['Grundriss EG.pdf', 'Schnitt A-A.pdf'], more: 3, to: '04 Einreichung', words: null, turn: null, sameAs: 'move-plans' },
    answerIn: null,
    createdAt: ago(12),
    updatedAt: ago(12),
  },
  {
    id: 'i-answered-unread',
    type: 'mention.requested',
    state: 'resolved',
    archived: false,
    read: false,
    actionable: true,
    resourceType: 'conversation',
    resourceId: 'c9',
    anchorId: 'm-9',
    actorName: 'Jakob Huber',
    actorUserId: 'u-jakob',
    count: 1,
    href: '/app/projects/p1/chat?session=c9#m-9',
    subject: 'Stellplätze Tiefgarage',
    related: null,
    excerpt: 'Sind 42 Stellplätze für die Einreichung genug?',
    mentions: [],
    variant: null,
    answerIn: null,
    createdAt: ago(95),
    updatedAt: ago(95),
  },
]

const mailRow = (
  id: string,
  type: InboxItemView['type'],
  overrides: Partial<InboxItemView>,
): InboxItemView => ({
  id,
  type,
  state: 'unread',
  read: false,
  archived: false,
  actionable: false,
  resourceType: 'project',
  resourceId: 'p1',
  anchorId: null,
  actorName: null,
  actorUserId: null,
  count: 1,
  href: '/app/projects/p1/files/mail',
  subject: 'Wohnbau Hietzing',
  related: null,
  excerpt: null,
  mentions: [],
  variant: null,
  answerIn: null,
  createdAt: ago(30),
  updatedAt: ago(30),
  ...overrides,
})

const MAIL_ITEMS: InboxItemView[] = [
  mailRow('m-waiting', 'inbound_mail.waiting', { actionable: true, count: 3, variant: 'unconfirmed', updatedAt: ago(4) }),
  mailRow('m-expiring', 'inbound_mail.expiring', { actionable: true, updatedAt: ago(60) }),
  mailRow('m-failed', 'inbound_mail.filing_failed', {
    actionable: true,
    variant: 'quota',
    anchorId: 'mail-2',
    href: '/app/projects/p1/files/mail/mail-2',
    updatedAt: ago(90),
  }),
  mailRow('m-cap', 'inbound_mail.cap_reached', { actionable: true, variant: 'nearly_full', updatedAt: ago(120) }),
  mailRow('m-decided', 'inbound_mail.decided', {
    actorName: 'Petra Huber',
    actorUserId: 'u-petra',
    related: 'Behörde/Bescheide',
    href: '/app/projects/p1/files?folder=f-bescheide',
    updatedAt: ago(150),
  }),
  mailRow('m-held', 'inbound_mail.held', { actionable: true, anchorId: 'mail-3', href: '/app/projects/p1/files/mail/mail-3', updatedAt: ago(2) }),
  mailRow('m-held-done', 'inbound_mail.held', {
    actionable: true,
    state: 'resolved',
    read: true,
    anchorId: 'mail-4',
    href: '/app/projects/p1/files/mail/mail-4',
    updatedAt: ago(130),
  }),
  mailRow('m-held-writers', 'inbound_mail.held_for_writers', { anchorId: 'mail-5', href: '/app/projects/p1/files/mail/mail-5', updatedAt: ago(8) }),
  mailRow('m-direct', 'inbound_mail.decided', {
    variant: 'direct',
    related: 'Behörde/Bescheide',
    href: '/app/projects/p1/files?folder=f-bescheide',
    updatedAt: ago(140),
  }),
  mailRow('m-rejected', 'inbound_mail.rejected', {
    actorName: 'Petra Huber',
    actorUserId: 'u-petra',
    state: 'read',
    href: '/app/projects/p1/files',
    updatedAt: ago(170),
  }),
  mailRow('m-fraud', 'inbound_mail.fraud_reported', {
    actorName: 'Petra Huber',
    actorUserId: 'u-petra',
    anchorId: 'mail-6',
    related: 'Miriam Huber ‹miriam.huber@mail.example›',
    excerpt: 'Dringend: Kontoänderung Honorarnote',
    href: '/app/projects/p1/files/mail/mail-6?status=handled',
    updatedAt: ago(1),
  }),
  mailRow('m-fraud-you', 'inbound_mail.rejected', {
    actorName: 'Petra Huber',
    actorUserId: 'u-petra',
    variant: 'reported',
    related: 'Miriam Huber ‹miriam.huber@mail.example›',
    href: '/app/projects/p1/files',
    updatedAt: ago(1),
  }),
  mailRow('m-expired', 'inbound_mail.expired', { state: 'read', href: '/app/projects/p1/files/mail?status=handled', updatedAt: ago(180) }),
  mailRow('m-appended', 'inbound_mail.appended', {
    resourceType: 'document',
    resourceId: 'd-verlauf',
    count: 2,
    href: '/app/projects/p1/files?doc=d-verlauf',
    updatedAt: ago(200),
  }),
  mailRow('m-follow', 'mail_thread.follow_expiring', {
    actionable: true,
    resourceType: 'document',
    resourceId: 'd-verlauf',
    href: '/app/projects/p1/files?doc=d-verlauf',
    updatedAt: ago(240),
  }),
  mailRow('m-follow-ended', 'mail_thread.follow_ended', { variant: 'thread_full', anchorId: 'follow-2', updatedAt: ago(260) }),
]

const waitingOn = (id: string, type: InboxItemView['type'], people: WaitingOnView['people'], days: number, over: Partial<WaitingOnView>): WaitingOnView => ({
  id, type, people, subject: null, related: null, excerpt: null, href: '/app/projects/p1/files?doc=d-eg-c', projectId: 'p1', projectName: 'Wohnanlage Linzer Straße',
  dueOn: null, since: ago(days * 1440), external: false, remindedOn: null, canRemind: true, ...over,
})

const dayFromNow = (days: number): string => new Date(now + days * 86_400_000).toISOString().slice(0, 10)

const WAITING_ON: WaitingOnView[] = [
  waitingOn('w1', 'drawing_review.response_requested', [{ userId: 'guest_1', name: 'Dipl.-Ing. Reiter' }], 9, { excerpt: 'Statik zu Index C: passt die Decke über EG?', dueOn: dayFromNow(-2), external: true, canRemind: false }),
  waitingOn('w2', 'annotation.assigned_to_you', [{ userId: 'u-jakob', name: 'Jakob Huber', promisedFor: new Date(now + 2 * 86_400_000).toISOString() }], 4, { canRemind: false, excerpt: 'Schachtgrößen mit der Haustechnik abgleichen' }),
  waitingOn('w3', 'document.review_requested', [{ userId: 'u-anna', name: 'Anna Weber' }, { userId: 'u-markus', name: 'Markus Hofer' }], 1, { subject: 'Baubeschreibung Einreichung' }),
]

const ARRIVING = [{ id: MIXED_SUMMARY.id, scope: 'project', projectId: 'p1', projectName: 'Wohnanlage Linzer Straße', createdAt: ago(3), sending: false, expected: 46, read: 31, failed: 2, held: 0 }]

const change3 = (id: string, words: string, guard: string | null, area: string | null) => ({
  id, comparisonId: '1', page: 1, olderPage: 1, foundAt: 1, kind: 'changed', guard, area, words, wordsBy: 'rule', newerBox: { x: 0, y: 0, w: 0.1, h: 0.1 }, olderBox: null, figures: [], shiftMm: null, inkBefore: [], annotationId: null,
})

const REVISION_CHANGES = {
  status: 'compared',
  askAgainInSeconds: null,
  unlisted: 0,
  pagesCut: false,
  comparisons: [],
  changes: [
    change3('c1', 'Wand im Kern B: 25 cm statt 30 cm', 'dimension', 'Stiegenhaus'),
    change3('c2', 'Tür zum Technikraum: EI₂ 30-C statt E 30-C', 'fire_rating', 'EG'),
    change3('c3', 'Fenster Zimmer 2 um 40 cm nach Osten verschoben', null, 'Top 4'),
  ],
  answers: [],
  revision: null,
  bulkNotes: [],
}

const isMailVariant = (): boolean =>
  typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('variant') === 'mail'

const NEWEST_FIRST = [...withProjects(ITEMS)].sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt))

const POSTPONED = new Set(['i3'])

/** The fixtures, moved by what is pressed on the page, so the preview behaves as the inbox does. */
let shelf: InboxItemView[] = NEWEST_FIRST.map((item) => ({
  ...item,
  matterKey: matterKeyOf({ ...item, groupKey: item.id }),
  askedBy: item.type.startsWith('agent.') || item.type.startsWith('base_knowledge') ? null : item.actorUserId,
  askedByName: item.actorName,
  category: pushCategoryOf(item.type, {}),
  doneAt: item.state === 'resolved' || item.state === 'inert' ? item.updatedAt : null,
  snoozedUntil: POSTPONED.has(item.id) ? new Date(now + 40 * 3_600_000).toISOString() : null,
}))

const inPlace = (place: InboxPlace): InboxItemView[] => shelf.filter((item) => placeOfItem(item) === place)
const mattersIn = (place: InboxPlace): number => new Set(inPlace(place).map((item) => item.matterKey)).size
const askersIn = (place: InboxPlace): number => new Set(inPlace(place).map((item) => item.askedBy ?? '')).size
const change = (matches: (item: InboxItemView) => boolean, next: Partial<InboxItemView>): void => {
  shelf = shelf.map((item) => (matches(item) ? { ...item, ...next } : item))
}

const BY_FILTER: Record<string, () => InboxItemView[]> = {
  requests: () => inPlace('todo'),
  news: () => inPlace('news'),
  later: () => inPlace('later'),
  done: () => inPlace('done'),
}

let rules: PushPreferences = DEFAULT_PUSH_PREFERENCES

function moveOnShelf(url: string, init: RequestInit | undefined): Response | null {
  const method = init?.method ?? 'GET'
  if (method === 'GET') return null
  const body = JSON.parse(String(init?.body ?? '{}')) as { itemIds?: string[]; until?: string; news?: true; archivedAt?: string }
  const at = new Date().toISOString()
  const named = (item: InboxItemView): boolean => body.itemIds?.includes(item.id) ?? false
  const one = /^\/api\/inbox\/([^/]+)\/(archive|snooze)$/.exec(url)
  if (one) {
    const [, id, act] = one
    const isIt = (item: InboxItemView): boolean => item.id === decodeURIComponent(id)
    if (act === 'snooze') change(isIt, { snoozedUntil: method === 'POST' ? body.until : null })
    else change(isIt, method === 'POST' ? { archived: true, doneAt: at } : { archived: false, doneAt: null })
  } else if (url === '/api/inbox/archive') {
    if (method === 'POST') change(named, { archived: true, doneAt: at })
    else change((item) => item.doneAt === body.archivedAt, { archived: false, doneAt: null })
  } else if (url === '/api/inbox/read') change(named, { read: true })
  else if (url === '/api/inbox/unread') change(named, { read: false })
  else return null
  return Response.json({ affected: 1, pending: mattersIn('todo'), archivedAt: at })
}

const PAGE = 50

const MARK_TOPICS: Record<string, string> = { 'mark-7': 'Brüstungshöhe im 2. OG unter 1,00 m' }

export const isEmptyVariant = (): boolean =>
  typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('variant') === 'empty'

export function installInboxShim(): void {
  if (typeof window === 'undefined' || process.env.NODE_ENV !== 'development') return
  const w = window as unknown as { __inboxShim?: boolean }
  if (!w.__inboxShim) {
    w.__inboxShim = true
    const real = window.fetch.bind(window)
    window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
      const empty = isEmptyVariant()
      const moved = moveOnShelf(url, init)
      if (moved) return moved
      if (url.startsWith('/api/inbox/summary')) {
        return Response.json({ pending: empty ? 0 : askersIn('todo'), unread: empty ? 0 : inPlace('news').filter((item) => !item.read).length })
      }
      if (url === '/api/notifications/push/config') return Response.json({ enabled: true, publicKey: 'preview' })
      if (url === '/api/notifications/push/devices') return Response.json({ devices: [] })
      if (url === '/api/notifications/push/preferences') {
        if (init?.method === 'PUT') rules = applyPushPreferencesPatch(rules, JSON.parse(String(init.body)) as PushPreferencesPatch)
        return Response.json({ preferences: rules })
      }
      if (url === '/api/upload-batches') return Response.json({ arriving: empty ? [] : ARRIVING })
      if (/^\/api\/upload-batches\/[^/]+$/.test(url)) return Response.json({ ...MIXED_SUMMARY, projectId: 'p1' })
      if (url === '/api/projects/p1') return Response.json({ name: 'Wohnanlage Linzer Straße' })
      if (url === '/api/inbox/waiting') return Response.json({ waiting: empty ? [] : WAITING_ON })
      if (/^\/api\/inbox\/waiting\/[^/]+\/remind$/.test(url)) return Response.json({ reminded: 1 })
      if (/\/review\/changes$/.test(url)) return Response.json(REVISION_CHANGES)
      if (url.startsWith('/api/inbox')) {
        const news = inPlace('news')
        const counts = {
          requests: empty ? 0 : mattersIn('todo'),
          news: empty ? 0 : mattersIn('news'),
          unread: empty ? 0 : news.filter((item) => !item.read).length,
          later: empty ? 0 : mattersIn('later'),
        }
        if (empty) return Response.json({ items: [], pending: 0, counts, hasMore: false, nextCursor: null })
        const params = new URL(url, window.location.origin).searchParams
        const rows = isMailVariant() ? MAIL_ITEMS : (BY_FILTER[params.get('filter') ?? 'requests'] ?? BY_FILTER.requests)()
        const start = Number(params.get('cursor') ?? 0)
        const items = rows.slice(start, start + PAGE)
        const hasMore = start + PAGE < rows.length
        return Response.json({ items, pending: askersIn('todo'), counts, hasMore, nextCursor: hasMore ? String(start + PAGE) : null })
      }
      const decision = /^\/api\/proposals\/([^/]+)(?:\/(apply|dismiss))?$/.exec(url)
      if (decision && decodeURIComponent(decision[1]) === NORM_PROPOSAL_ID) {
        const status = { apply: 'applied', dismiss: 'dismissed' } as const
        return Response.json(normProposal(decision[2] ? status[decision[2] as keyof typeof status] : 'proposed'))
      }
      if (/^\/api\/assignments\/document\/[^/]+\/candidates/.test(url)) {
        return Response.json({ candidates: MENTIONABLE })
      }
      const sheet = /\/api\/documents\/([^/]+)\/file$/.exec(url)
      if (sheet) return new Response(a1SheetPdf('C'), { headers: { 'Content-Type': 'application/pdf' } })
      const one = /^\/api\/documents\/([^/]+)\/annotations\/([^/?]+)$/.exec(url)
      if (one && init?.method === 'PATCH') {
        const [, documentId, markId] = one.map(decodeURIComponent)
        return Response.json({ annotation: { ...markThread(documentId, markId), status: 'resolved' } })
      }
      if (one && (init?.method ?? 'GET') === 'GET') {
        const [, documentId, markId] = one.map(decodeURIComponent)
        const item = ITEMS.find((entry) => entry.resourceId === documentId && entry.anchorId === markId)
        const asks = item?.type === 'agent.asks_you'
        const seed = { body: asks ? MARK_TOPICS[markId] ?? 'Brüstungshöhe im 2. OG prüfen' : (item?.excerpt ?? 'Anmerkung'), question: asks ? item?.excerpt : null }
        return Response.json({ annotation: markThread(documentId, markId, seed) })
      }
      const reply = /^\/api\/documents\/([^/]+)\/annotations\/([^/?]+)\/replies$/.exec(url)
      if (reply && init?.method === 'POST') {
        return Response.json(replyToMark(reply[1], reply[2], JSON.parse(String(init.body ?? '{}'))), { status: 201 })
      }
      if (url.startsWith('/api/stream')) {
        return new Response(null, { status: 404 })
      }
      return real(input, init)
    }
  }
}
