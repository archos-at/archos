import type { en } from '../en'

export const presence: typeof en.presence = {
  status: {
    connected: 'Verbunden',
    reconnecting: 'Verbindung unterbrochen',
    offline: 'Keine Verbindung',
  },
  retry: 'Erneut versuchen',
  tooltip: {
    connected: 'Sie sind verbunden. Alles ist auf dem aktuellen Stand.',
    reconnecting: 'Der Server antwortet gerade nicht. Es wird laufend von selbst erneut versucht.',
    offline: 'Dieses Gerät hat kein Netz. Sobald es wieder da ist, verbindet sich die Seite von selbst.',
  },
  signedOut: {
    title: 'Sie sind abgemeldet',
    description:
      'Ihre Anmeldung ist abgelaufen. Melden Sie sich in einem neuen Tab wieder an. Diese Seite bleibt offen, mit allem, was Sie eingegeben haben, und macht danach an dieser Stelle weiter.',
    signIn: 'Anmelden',
    later: 'Später',
  },
  signedIn: {
    title: 'Sie sind wieder angemeldet',
    description: 'Sie können diesen Tab schließen und auf der vorigen Seite weiterarbeiten.',
    home: 'Zur Startseite',
  },
  piloti: {
    onBehalfOf: '{productName} · für {name}',
    forSuffix: '· für {name}',
    reading: 'liest Seite {page}',
  },
}
