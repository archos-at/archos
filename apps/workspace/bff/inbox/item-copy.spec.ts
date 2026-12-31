import { describe, expect, it } from 'vitest'
import { collaborationCopy } from '@/i18n/namespaces/collaboration'
import { createTranslator } from '@/i18n/translate'
import { inboxItemCopy } from './item-copy'
import type { InboxItemView, InboxProposalAsk } from './types'
import { PRODUCT_NAME } from '@/lib/brand'

const dictionary = { collaboration: collaborationCopy.messages.de }
const t = createTranslator(dictionary, 'collaboration')

function quarantined(overrides: Partial<InboxItemView> = {}): InboxItemView {
  return {
    id: 'item-1',
    type: 'document.quarantined',
    state: 'unread',
    archived: false,
    read: false,
    actionable: false,
    resourceType: 'organization',
    resourceId: 'org-1',
    anchorId: null,
    actorName: 'Anna Weber',
    actorUserId: 'u-anna',
    count: 1,
    href: '/app/organization/quarantine',
    subject: 'Lohnzettel_März.pdf',
    related: null,
    excerpt: null,
    mentions: [],
    variant: 'iban',
    answerIn: null,
    createdAt: '2026-10-17T10:00:00.000Z',
    updatedAt: '2026-10-17T10:00:00.000Z',
    ...overrides,
  }
}

describe('a reviewer’s notice about held files', () => {
  it('names the file and what it was held for, never the value found', () => {
    expect(inboxItemCopy(quarantined(), t, dictionary)).toEqual({
      title: '1 Datei wartet in der Quarantäne',
      body: '„Lohnzettel_März.pdf“ enthält eine IBAN. Kein Modell hat sie gelesen. Zulassen oder löschen?',
    })
  })

  it('says the newest of several is only the newest', () => {
    const { title, body } = inboxItemCopy(quarantined({ count: 3, variant: 'term' }), t, dictionary)
    expect(title).toBe('3 Dateien warten in der Quarantäne')
    expect(body).toBe(
      'Zuletzt „Lohnzettel_März.pdf“, mit einem Begriff aus der Liste sensibler Daten. Prüfen Sie sie: zulassen oder löschen.'
    )
  })

  it('claims no unread file when the vision model read the pages the match was in', () => {
    const { body } = inboxItemCopy(quarantined({ variant: 'transcript' }), t, dictionary)
    expect(body).toContain('Bildmodell')
    expect(body).not.toContain('Kein Modell')
  })

  it('keeps the sentence it had for a row from before it named the file', () => {
    const { body } = inboxItemCopy(quarantined({ subject: null, variant: null }), t, dictionary)
    expect(body).toBe('Kein Modell hat sie gelesen. Prüfen Sie sie: zulassen oder löschen.')
  })

  it('says why to a reviewer asked to look at a held file', () => {
    const { title, body } = inboxItemCopy(
      quarantined({ type: 'document.release_requested', variant: 'at_svnr' }),
      t,
      dictionary
    )
    expect(title).toBe('Anna Weber bittet Sie, „Lohnzettel_März.pdf“ zu prüfen')
    expect(body).toBe(
      'Sie enthält eine Sozialversicherungsnummer. Sehen Sie sie an und lassen Sie sie zu oder löschen Sie sie.'
    )
  })
})

describe('a request for a folder on the office’s server', () => {
  const requested = (state: InboxItemView['state']) => quarantined({ type: 'file_server.folder_requested', state, resourceType: 'project', variant: null, subject: 'Lindengasse' })

  it('says once it is settled that whoever asked was told', () => {
    expect(inboxItemCopy(requested('unread'), t, dictionary).body).toContain('was darin liegt')
    expect(inboxItemCopy(requested('resolved'), t, dictionary).body).toBe('Anna Weber hat eine Nachricht bekommen.')
  })
})

describe('the agent’s Rückfrage, by where it is answered', () => {
  const asks = (answerIn: InboxItemView['answerIn']) =>
    quarantined({
      type: 'agent.asks_you',
      resourceType: 'document',
      resourceId: 'doc-1',
      anchorId: 'mark-4',
      actorName: null,
      actorUserId: null,
      href: '/app/projects/p1/files?doc=doc-1&review=1&mark=mark-4',
      subject: 'Grundriss EG',
      related: '4',
      excerpt: 'Gilt die Höhe ab Rohdecke?',
      variant: null,
      answerIn,
    })
  const enDictionary = { collaboration: collaborationCopy.messages.en }
  const enT = createTranslator(enDictionary, 'collaboration')

  it('says the answer goes in the review when the row leads there', () => {
    expect(inboxItemCopy(asks('review'), t, dictionary).body).toBe(
      `Antworten Sie im Dokument. Von dort erreicht Ihre Antwort ${PRODUCT_NAME}.`,
    )
    expect(inboxItemCopy(asks('review'), enT, enDictionary).body).toBe(
      `Answer in the document. From there your answer reaches ${PRODUCT_NAME}.`,
    )
  })

  it('keeps the thread for a row that answers in place', () => {
    expect(inboxItemCopy(asks('row'), t, dictionary).body).toBe(
      `${PRODUCT_NAME} wartet auf Ihre Antwort. Antworten Sie im Verlauf der Anmerkung.`,
    )
    expect(inboxItemCopy(asks(null), enT, enDictionary).body).toBe(
      `${PRODUCT_NAME} is waiting for your answer. Reply in the annotation’s thread.`,
    )
  })
})

it('never puts a hidden name into a sentence', () => {
  const hidden = quarantined({ type: 'document.assigned_to_you', resourceType: 'conversation', href: null, subject: null, variant: null })
  expect(inboxItemCopy(hidden, t, dictionary)).toEqual({ title: collaborationCopy.messages.de.inbox.inert, body: null })
})

describe('a page that names the reader', () => {
  const names = (overrides: Partial<InboxItemView> = {}) =>
    quarantined({ type: 'document.mentioned', actionable: true, resourceType: 'document', resourceId: 'page-1', subject: 'Jour fixe', excerpt: 'Lift prüft @Jakob Holzer.', variant: null, ...overrides })
  const english = { collaboration: collaborationCopy.messages.en }

  it('says who mentioned them, on which page, and quotes the line', () => {
    expect(inboxItemCopy(names(), t, dictionary)).toMatchObject({
      title: 'Anna Weber hat Sie auf der Seite „Jour fixe“ erwähnt',
      body: 'Lift prüft @Jakob Holzer.',
    })
    expect(inboxItemCopy(names(), createTranslator(english, 'collaboration'), english).title).toBe('Anna Weber mentioned you on the page “Jour fixe”')
  })

  it('still says where when the writer or the line is unknown', () => {
    expect(inboxItemCopy(names({ actorName: null, excerpt: null }), t, dictionary)).toMatchObject({
      title: 'Sie wurden auf der Seite „Jour fixe“ erwähnt',
      body: 'Öffnen Sie die Seite, um die Stelle zu lesen.',
    })
  })
})

describe('what a row says, by its count, its state and what the reader may still see', () => {
  const english = { collaboration: collaborationCopy.messages.en }
  const enT = createTranslator(english, 'collaboration')
  const said = (overrides: Partial<InboxItemView>) => inboxItemCopy(quarantined({ subject: 'Atrium', variant: null, ...overrides }), enT, english)

  it('says of a read upload only that it is read, and what to do with it to whoever opens it', () => {
    const upload = { type: 'upload.completed', resourceType: 'upload_batch', href: '/app/uploads/b1' } as const
    expect(said(upload)).toEqual({ title: 'Your upload has been read', body: null, how: 'Open the summary to see what arrived.' })
  })

  it('has a neutral sentence for a type this build does not know', () => {
    expect(said({ type: 'conversation.reaction' as never }).title).toBe('Something happened')
  })

  it('counts the messages of a group and says who wrote last, and claims no new one once they are read', () => {
    const chat = { type: 'conversation.activity', resourceType: 'conversation' } as const
    expect(said({ ...chat, count: 3 }).title).toBe('3 new messages in “Atrium”, latest from Anna Weber')
    expect(said({ ...chat, count: 0, state: 'read', read: true }).title).toBe('Messages in “Atrium”')
  })

  it('says whose question an answered one was', () => {
    expect(said({ type: 'mention.requested', resourceType: 'conversation', state: 'resolved' }).title).toBe('Anna Weber’s question has been answered')
  })

  it('tells a thread without a name from one the reader may no longer see', () => {
    const asked = { type: 'mention.requested', resourceType: 'conversation', subject: null } as const
    expect(said(asked).body).toBe('in Untitled conversation')
    expect(said({ ...asked, href: null }).body).toBe('This is no longer available to you.')
  })
})

describe('what a row about an annotation says', () => {
  const onMark = (overrides: Partial<InboxItemView>) =>
    inboxItemCopy(
      quarantined({
        type: 'annotation.assigned_to_you',
        actionable: true,
        resourceType: 'document',
        resourceId: 'doc-eg',
        anchorId: 'mark-4',
        href: '/app/projects/p1/files?doc=doc-eg&review=1&mark=mark-4',
        subject: 'Grundriss EG',
        related: '4',
        excerpt: 'Türbreite prüfen',
        variant: 'person',
        ...overrides,
      }),
      t,
      dictionary,
      'de',
    )
  const agent = { actorName: null, actorUserId: null, variant: null } as const

  it('says until when the reader is responsible, then that the day is near, then that it has passed', () => {
    expect(onMark({ dueOn: '2099-10-24' }).body).toBe('Sie sind dafür zuständig, bis 24. Okt. 2099. Antworten Sie im Verlauf oder erledigen Sie die Anmerkung.')
    expect(onMark({ ...agent, dueOn: '2026-10-18', variant: 'due_soon' }).title).toBe('Anmerkung 4 in „Grundriss EG“ ist am 18. Okt. 2026 fällig')
    const late = onMark({ ...agent, dueOn: '2026-10-18', variant: 'overdue' })
    expect(late.title).toBe('Anmerkung 4 in „Grundriss EG“ war am 18. Okt. 2026 fällig')
    expect(late.body).toContain('die Frist ist abgelaufen')
  })

  it.each([
    [{ count: 1 }, 'Anna Weber hat zu Anmerkung 4 in „Grundriss EG“ geantwortet'],
    [{ count: 3 }, '3 neue Antworten zu Anmerkung 4 in „Grundriss EG“, zuletzt von Anna Weber'],
    [{ count: 3, subject: null }, '3 neue Antworten zu Anmerkung 4, zuletzt von Anna Weber'],
    [{ count: 1, actorName: null, actorUserId: null }, 'Neue Antwort zu Anmerkung 4 in „Grundriss EG“'],
    [{ count: 0, state: 'read', read: true }, 'Antworten zu Anmerkung 4 in „Grundriss EG“'],
  ] as const)('counts the replies on it: %o', (row, title) => {
    expect(onMark({ type: 'annotation.activity', actionable: false, variant: 'reply', ...row }).title).toBe(title)
  })

  it('names it even where the document has no name', () => {
    expect(onMark({ ...agent, type: 'agent.work_done', subject: null }).title).toBe(`${PRODUCT_NAME} hat Anmerkung 4 für Sie bearbeitet`)
  })

  it.each([
    ['budget', 'Das Nutzungsbudget ist aufgebraucht.'],
    ['busy', 'kam nicht rechtzeitig dazu, weil gerade zu viel zu tun war.'],
    ['access', 'konnte sich nicht in Ihrem Namen anmelden.'],
    ['error', 'Die Bearbeitung brach ab, bevor eine Antwort da war.'],
    [null, 'noch einmal darum oder bearbeiten Sie sie selbst'],
    ['quota_from_the_future', 'noch einmal darum oder bearbeiten Sie sie selbst'],
  ])('says why the agent did not get it done: %s', (variant, why) => {
    const { title, body } = onMark({ ...agent, type: 'agent.work_failed', variant })
    expect(title).toBe(`${PRODUCT_NAME} konnte Anmerkung 4 in „Grundriss EG“ nicht bearbeiten`)
    expect(body).toContain(why)
  })

  it('names neither it nor the reason to a reader who may no longer see it', () => {
    expect(onMark({ ...agent, type: 'agent.work_failed', href: null, subject: null, related: null, excerpt: null })).toEqual({
      title: `${PRODUCT_NAME} konnte eine Anmerkung nicht bearbeiten`,
      body: 'Das ist für Sie nicht mehr verfügbar.',
    })
  })

  it('says how many of a new revision’s are still open, and which revision they are from', () => {
    const revision = { type: 'document.new_revision', actionable: false, related: null, excerpt: null } as const
    expect(onMark({ ...revision, variant: 'marks', openMarks: 4, marksRevision: 2 }).body).toBe('4 offene Anmerkungen aus Fassung 2 prüfen')
    expect(onMark({ ...revision, variant: 'mark_earlier', openMarks: 1, marksRevision: null }).body).toBe('1 offene Anmerkung aus der vorigen Fassung prüfen')
  })
})

describe('a proposal that waits', () => {
  const ask: InboxProposalAsk = { operation: null, service: null, names: ['Lageplan.pdf'], more: 0, to: '04 Pläne', words: null, turn: null, sameAs: 'x' }
  const waiting = (proposal: Partial<InboxProposalAsk>, overrides: Partial<InboxItemView> = {}): string =>
    inboxItemCopy(quarantined({ type: 'agent.proposal_waiting', variant: 'operation', actionable: true, proposal: { ...ask, ...proposal }, ...overrides }), t, dictionary, 'de').title

  it('is told by its change, with what happens and where before a long file name', () => {
    expect(waiting({}, { variant: 'move' })).toBe('Verschieben nach 04 Pläne: Lageplan.pdf')
    expect(waiting({ more: 2 }, { variant: 'move' })).toBe('Verschieben nach 04 Pläne: Lageplan.pdf und 2 weitere')
    expect(waiting({ names: [], to: null, words: 'Flächen netto angeben' }, { variant: 'memory' })).toBe('Merken: „Flächen netto angeben“')
    expect(waiting({ operation: 'project-status-set', names: ['Wettbewerb Nord'], to: null, turn: 'closed' })).toBe('Abschließen: Wettbewerb Nord')
    expect(waiting({ operation: 'connector-call', service: 'Slack', names: ['send message'], to: null, words: 'Hallo' })).toBe('Slack verwenden: send message, „Hallo“')
  })

  it('keeps the general sentence where nothing more is known, the reader may not see it or it is over', () => {
    const general = waiting({ names: [], to: null }, { variant: 'move' })
    expect(general).not.toContain('Lageplan')
    expect(waiting({}, { variant: 'move', href: null })).not.toContain('Lageplan')
    expect(waiting({}, { variant: 'move', state: 'resolved' })).not.toContain('Verschieben nach')
  })
})

describe('a line under the name of whoever asks', () => {
  const short = (overrides: Partial<InboxItemView>) => inboxItemCopy(quarantined({ actionable: true, resourceType: 'project', resourceId: 'p1', subject: 'Lindengasse', excerpt: null, variant: null, ...overrides }), t, dictionary).short

  it('starts with what the reader is to do', () => {
    expect(short({ type: 'document.review_requested', subject: 'Plan EG.pdf' })).toBe('Freigeben: Plan EG.pdf')
    expect(short({ type: 'decision.confirm_requested', variant: 'reminder', excerpt: 'Fenster in Holz-Alu' })).toBe('Entscheidung bestätigen: Fenster in Holz-Alu')
    expect(short({ type: 'decision.confirm_requested', variant: 'said_over', excerpt: 'Fenster in Holz-Alu' })).toBe('Gilt das noch? Fenster in Holz-Alu')
  })

  it('is left out once nobody waits any more', () => {
    expect(short({ type: 'document.review_requested', state: 'resolved' })).toBeUndefined()
  })
})
