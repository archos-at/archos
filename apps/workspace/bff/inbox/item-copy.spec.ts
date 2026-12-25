import { describe, expect, it } from 'vitest'
import { collaborationCopy } from '@/i18n/namespaces/collaboration'
import { createTranslator } from '@/i18n/translate'
import { inboxItemCopy } from './item-copy'
import type { InboxItemView } from './types'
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
    expect(inboxItemCopy(names(), t, dictionary)).toEqual({
      title: 'Anna Weber hat Sie auf der Seite „Jour fixe“ erwähnt',
      body: 'Lift prüft @Jakob Holzer.',
    })
    expect(inboxItemCopy(names(), createTranslator(english, 'collaboration'), english).title).toBe('Anna Weber mentioned you on the page “Jour fixe”')
  })

  it('still says where when the writer or the line is unknown', () => {
    expect(inboxItemCopy(names({ actorName: null, excerpt: null }), t, dictionary)).toEqual({
      title: 'Sie wurden auf der Seite „Jour fixe“ erwähnt',
      body: 'Öffnen Sie die Seite, um die Stelle zu lesen.',
    })
  })
})
