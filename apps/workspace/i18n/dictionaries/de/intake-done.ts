import type { en } from '../en'

export const intakeDone: typeof en.intakeDone = {
  title: 'Die Einrichtung ist abgeschlossen.',
  lead: 'Die bestätigten Werte stehen jetzt in den Angaben zum Projekt. Zu Ihren Unterlagen können Sie ab jetzt fragen.',
  sheet: {
    label: 'Das Projekt auf einen Blick',
    section: 'Schnitt',
    sectionAlt: 'Schema mit {count, plural, one {# oberirdischem Geschoß} other {# oberirdischen Geschoßen}}',
    ground: '±0,00',
    project: 'Projekt',
    address: 'Adresse',
    buildingClass: 'Gebäudeklasse',
    highRise: 'Hochhaus',
    escapeLevel: 'Fluchtniveau',
    storeys: 'Oberirdische Geschoße',
    units: 'Nutzungseinheiten',
    documents: 'Unterlagen',
    files: '{count, plural, one {# Datei} other {# Dateien}}',
    law: 'Es gilt',
  },
  ask: {
    label: 'Ihre Frage zum Projekt',
    placeholder: 'Was möchten Sie zu diesem Projekt wissen?',
    send: 'Frage stellen',
    starters: 'Erste Fragen an Ihre Unterlagen',
  },
  open: '{count, plural, one {# Rückfrage ist} other {# Rückfragen sind}} noch offen. {productName} fragt im Chat danach, wenn die Antwort gebraucht wird.',
  answer: 'Jetzt beantworten',
  toProject: 'Zum Projekt',
}
