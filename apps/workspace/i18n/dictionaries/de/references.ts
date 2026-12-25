import type { en } from '../en'

export const references: typeof en.references = {
  intro: 'Abgeschlossene Projekte des Büros, die diesem ähneln. {productName} zieht sie im Chat als Präzedenzfälle heran.',
  basis: {
    title: 'Verglichen nach',
    fact: '{label}: {value}',
    missing: 'Im Briefing fehlt noch: {facts}.',
  },
  empty: {
    title: 'Noch keine abgeschlossenen Projekte im Büro.',
    description: 'Sobald ein Projekt abgeschlossen ist, erscheint es hier, mit dem, was es mit diesem gemeinsam hat.',
  },
  noneAlike: 'Kein abgeschlossenes Projekt teilt bisher ein Merkmal mit diesem.',
  others: {
    title: 'Weitere abgeschlossene Projekte',
    description: 'Ohne erfasste Gemeinsamkeit mit diesem Projekt, die neuesten zuerst.',
  },
  more: '… und {count, plural, one {# weiteres abgeschlossenes Projekt} other {# weitere abgeschlossene Projekte}}, die {productName} im Chat ebenfalls durchsucht.',
  ask: {
    action: '{productName} fragen',
    question: 'Was können wir aus dem Projekt „{name}“ für dieses Projekt übernehmen?',
  },
  fields: {
    period: 'Zeitraum',
    bundesland: 'Bundesland',
    oibEdition: 'OIB-Ausgabe',
    oibEditionValue: 'OIB-Richtlinien {edition}',
    sharedTraits: 'Gemeinsam',
    unconfirmed: 'aus den Unterlagen, unbestätigt',
  },
  decisions: {
    title: 'Entscheidungen',
    kind: {
      decision: 'Entscheidung',
      constraint: 'Vorgabe',
    },
    origin: {
      person: 'von einer Person bestätigt',
      documents: 'aus den Unterlagen erschlossen',
      agent: 'von {productName} notiert',
    },
    source: '{file}, S. {page}',
    sourceWithoutPage: '{file}',
  },
  permits: {
    title: 'Bescheide und Auflagen',
    kind: {
      approval: 'Bewilligung',
      information_request: 'Nachforderung',
      refusal: 'Ablehnung',
      other: 'Sonstiges',
    },
    requirementKind: {
      condition: 'Auflage',
      information_request: 'Nachforderung',
      note: 'Hinweis',
    },
    issuedOn: 'Ausgestellt am {date}',
  },
  summary:
    '{decisions, plural, one {# Entscheidung} other {# Entscheidungen}} · {permits, plural, one {# Bescheid} other {# Bescheide}}',
}
