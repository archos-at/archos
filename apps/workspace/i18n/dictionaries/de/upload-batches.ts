import type { en } from '../en'

export const uploadBatches: typeof en.uploadBatches = {
  summary: {
    title: 'Was angekommen ist',
    loading: 'Übersicht wird geladen …',
    place: {
      project: 'Projekt',
      office_shelf: 'Bürobibliothek',
      session: 'Chat',
    },
    open: {
      project: 'Dateien öffnen',
      office_shelf: 'Bürobibliothek öffnen',
      session: 'Chat öffnen',
    },
    state: {
      sending: 'Der Upload läuft noch.',
      reading: '{productName} liest noch. Diese Übersicht aktualisiert sich von selbst.',
      done: 'Alles ist gelesen.',
      doneHeld: 'Alles bis auf die zurückgehaltenen Dateien ist gelesen. {productName} zeigt sie keinem Modell.',
    },
    counts: {
      label: 'Auf einen Blick',
      unchanged: 'Unverändert',
      excluded: 'Nicht hochgeladen',
      changed: 'Geändert',
      protected: 'Geschützt',
    },
    uploadFailed:
      '{count, plural, one {# Datei kam nicht an. Laden Sie sie erneut hoch.} other {# Dateien kamen nicht an. Laden Sie sie erneut hoch.}}',
    types: {
      title: 'Dokumenttypen',
    },
    excluded: {
      title: 'Nicht hochgeladen',
      description:
        'Die Namensprüfung hat diese Dateien nicht hochgeladen, gespeichert wurde nichts davon. Ihr Büro stuft diese Begriffe in Datei- und Ordnernamen als sensibel ein.',
      listLabel: 'Nicht hochgeladene Dateien nach Begriff',
    },
    files: {
      title: 'Dateien',
      root: {
        project: 'Projektordner',
        office_shelf: 'Bürobibliothek',
        session: 'Chat',
      },
      empty: 'Keine Datei dieses Uploads ist bei {productName} angekommen.',
      pages: '{count, plural, one {# Seite} other {# Seiten}}',
      openInFiles: 'In der Ablage öffnen',
      openInOfficeShelf: 'In der Bürobibliothek öffnen',
      changedHint: 'Neue Fassung eines Dokuments, das schon hier lag. Die bisherige bleibt unter „Fassungen und Freigabe“ lesbar.',
      protectedHint: 'Liegt in einem Ordner mit eigenem Zugriff. Wer ihn öffnen und ändern darf, zeigt das Schloss am Ordner.',
      requestRelease: 'Prüfung anfragen',
      releaseRequested: 'Prüfung angefragt',
      releaseRequestedToast: 'Die Personen, die „{name}“ prüfen und zulassen dürfen, sind benachrichtigt.',
      releaseRequestNobody: 'Außer Ihnen darf niemand „{name}“ prüfen. Sie finden die Datei unter Organisation → Quarantäne.',
      releaseRequestError: 'Die Anfrage konnte nicht gesendet werden. Bitte versuchen Sie es erneut.',
      allowAnyway: 'Trotzdem zulassen',
      viewFinding: 'Fundstelle ansehen',
      allowAnywayTitle: '„{name}“ trotzdem zulassen?',
      allowAnywayDescription:
        'Sehen Sie sich zuerst die Fundstelle an. Lassen Sie die Datei nur zu, wenn sie nichts enthält, was Ihr Büro schützen will, etwa weil die Zahl keine echte Kartennummer ist oder der Begriff hier etwas anderes meint. {productName} liest sie dann wie jeden anderen Upload, und Sprachmodelle sehen ihren Inhalt. Ihre Entscheidung wird mit Ihrem Namen protokolliert.',
      allowedAnyway: 'Zugelassen. {productName} liest die Datei jetzt.',
    },
    notFound: {
      title: 'Übersicht nicht gefunden',
      description: 'Diese Übersicht gibt es nicht mehr oder sie gehört jemand anderem.',
    },
    error: {
      title: 'Die Übersicht konnte nicht geladen werden',
      description: 'Prüfen Sie die Verbindung und versuchen Sie es erneut.',
    },
  },
  history: {
    title: 'Uploads',
    description:
      'Wer wann wie viele Dateien hochgeladen hat. Die Übersicht Datei für Datei sieht jede Person nur für ihre eigenen Uploads.',
    you: 'Sie',
    files: '{count, plural, one {# Datei} other {# Dateien}}',
    open: 'Übersicht',
    openLabel: 'Übersicht Ihres Uploads vom {date} öffnen',
    countsLabel: 'Ergebnis',
    empty: {
      title: 'Noch keine Uploads',
      description: 'Uploads in dieses Projekt erscheinen hier, mit dem, was aus jeder Datei geworden ist.',
    },
    error: 'Der Verlauf der Uploads konnte nicht geladen werden.',
    more: 'Ältere Uploads laden',
    moreError: 'Die älteren Uploads konnten nicht geladen werden. Versuchen Sie es erneut.',
  },
}
