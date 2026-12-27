import type { en } from '../en'

export const intakeStart: typeof en.intakeStart = {
  title: {
    read: 'Ihre Unterlagen sind gelesen',
    reading: 'Ihre Unterlagen werden gelesen',
  },
  whileReading: 'Fragen können Sie schon jetzt. Die Einrichtung bleibt offen, bis alles gelesen ist.',
  facts: {
    documents: '{count, plural, one {# Dokument} other {# Dokumente}}',
    reading: 'liest noch, {read} von {total}',
    unreadable: '{count} nicht lesbar',
    unread: '{count} noch nicht gelesen',
    sites: 'zwei Angaben zum Ort: {sites}',
    or: 'oder',
    class: 'Gebäudeklasse {value}',
    highRise: 'Hochhaus',
    fromDocuments: 'aus den Unterlagen, nicht bestätigt',
    unconfirmed: 'nicht bestätigt',
  },
  ask: {
    label: 'Ihre Frage zum Projekt',
    placeholder: 'Was möchten Sie zu diesem Projekt wissen?',
    send: 'Frage stellen',
    starters: 'Erste Fragen an Ihre Unterlagen',
  },
  site: {
    title: 'Wo wird gebaut?',
    save: 'Speichern',
    saving: 'Wird gespeichert …',
    later: 'Später',
    failed: 'Der Ort konnte nicht gespeichert werden. Bitte versuchen Sie es noch einmal.',
  },
  profile: {
    label: 'Angaben zum Projekt',
    found: '{count} gefunden',
    none: 'noch keine gefunden',
    contested: '{count, plural, one {# widersprüchlich} other {# widersprechen sich}}',
    open: 'Ansehen',
  },
  bar: {
    back: 'Zurück',
    toProject: 'Zum Projekt',
  },
}
