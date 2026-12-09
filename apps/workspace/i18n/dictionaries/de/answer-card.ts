import type { en } from '../en'

export const answerCard: typeof en.answerCard = {
  heading: 'Antwort von {productName}',
  waiting: 'Die Antwort wird geladen …',
  working: '{productName} arbeitet an der Antwort …',
  workingElsewhere: '{productName} arbeitet noch an der Antwort. Sie erscheint in {productName}, sobald sie fertig ist.',
  unreadable: 'Diese Antwort konnte nicht angezeigt werden.',
  ended: {
    canceled: 'Die Frage wurde abgebrochen.',
    failed: '{productName} konnte die Frage nicht beantworten.',
    rejected: '{productName} hat die Frage nicht angenommen.',
  },
  openConversation: 'In {productName} öffnen',
  openSource: 'Öffnen',
  openSourceAria: 'Quelle {number} öffnen: {label}',
  linkRefused: 'Der Link konnte hier nicht geöffnet werden: {url}',
  showPassage: 'Fundstelle zeigen',
  hidePassage: 'Fundstelle ausblenden',
  unverifiedCitation: 'Beleg nicht verifiziert',
  unverifiedQuote: 'nicht wörtlich in der Quelle belegt',
  filed: 'Abgelegt',
  kinds: {
    building_law: 'Baurecht & Richtlinien',
    office: 'Bürobibliothek',
    project: 'Projektwissen',
    web: 'Webquelle',
    measurement: 'Modellmessung',
  },
}
