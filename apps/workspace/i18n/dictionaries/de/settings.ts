import type { en } from '../en'

export const settings: typeof en.settings = {
  title: 'Einstellungen',
  loading: 'Einstellungen werden geladen …',
  ariaLabel: 'Einstellungen',
  savedAutomatically: 'Einstellungen werden automatisch gespeichert.',
  appearance: {
    uiTheme: 'Design-Optionen',
    uiThemeAria: 'Oberflächendesign',
  },
  language: {
    heading: 'Sprache',
    ariaLabel: 'Sprache der Oberfläche',
  },
  openProfile: 'Vollständiges Profil öffnen',
  project: {
    nav: {
      label: 'Projekteinstellungen',
      overview: 'Übersicht',
      members: 'Mitglieder',
      memory: 'Projektgedächtnis',
      skills: 'Skills',
      usage: 'Nutzung & Budget',
      documents: 'Dokumente & Index',
      design: 'Erscheinungsbild',
      references: 'Ähnliche Projekte',
    },
    overview: {
      about: 'Projekt',
      sections: 'Bereiche',
      name: 'Name',
      briefing: 'Steckbrief',
      briefingEmpty: 'Noch keiner',
      openSetup: 'Einrichtung fortsetzen',
      unreadable: 'Nicht geladen',
      activity: {
        label: 'Aktivität',
        thisMonth: 'Diesen Monat',
        asked: '{questions, plural, one {# Frage} other {# Fragen}} · {people, plural, one {# Person} other {# Personen}}',
        none: 'Keine Fragen',
        questions: '{count, plural, one {# Frage} other {# Fragen}}',
        empty: 'In den letzten 30 Tagen keine Fragen.',
      },
      similar: {
        none: 'Keine',
      },
      usage: {
        ofLimit: '{spent} von {limit}',
        blocked: 'Limit erreicht',
      },
      documents: {
        count: '{count, plural, one {# Dokument} other {# Dokumente}}',
        empty: 'Noch keine',
      },
      memory: {
        notes: '{count, plural, one {# Notiz} other {# Notizen}}',
        toReview: '{count} zu prüfen',
        empty: 'Noch leer',
      },
      members: {
        empty: 'Niemand zugewiesen',
      },
    },
    members: {
      title: 'Mitglieder',
      description:
        'Weisen Sie Organisationsmitgliedern Projektrollen zu. Organisations-Admins haben immer Zugriff.',
    },
    memory: {
      readOnlyHint:
        'Sie können lesen, was {productName} sich merkt. Ändern erfordert Schreibrechte im Projekt.',
    },
    usage: {
      title: 'Nutzung',
      description: 'Gemessen an den Limits, die {productName} hier stoppen würden.',
      today: 'Heute',
      thisMonth: 'Dieser Monat',
      requests: '{count, plural, one {# Anfrage} other {# Anfragen}}',
      byModelTitle: 'Nach Modell, dieser Monat',
      empty: 'In diesem Monat wurde in diesem Projekt noch nichts verbraucht.',
      limitTitle: 'Projektlimit',
      limitDescription:
        'Ein Limit hier stoppt {productName} nur in diesem Projekt, bevor das Limit der Organisation erreicht ist. Es kann das Limit der Organisation nie überschreiten.',
      noProjectLimit: 'Kein Projektlimit. Es gilt nur das Limit der Organisation.',
      orgCeiling: 'Limit der Organisation: {limits}',
      orgCeilingNone: 'Die Organisation hat kein Limit gesetzt.',
      setLimit: 'Limit setzen',
      editLimit: 'Limit ändern',
      blockedProject: 'Das Limit dieses Projekts ist ausgeschöpft. Neue Anfragen hier werden blockiert.',
      blockedOrganization:
        'Das Limit der Organisation ist ausgeschöpft. Neue Anfragen werden überall blockiert.',
    },
    documents: {
      uploadsTitle: 'Upload-Verlauf',
      indexTitle: 'Wissensindex',
      indexDescription:
        'Den indexierten Inhalt aller Dokumente dieses Projekts neu aufbauen. Ihre Dateien bleiben, wie sie sind.',
      reindexAction: 'Projekt neu indizieren',
      reindexConfirmTitle: 'Alle Dokumente dieses Projekts neu indizieren?',
      reindexBusy: 'Wird neu indiziert …',
      reindexStarted:
        'Die Neuindizierung läuft im Hintergrund und setzt sich nach einem Neustart fort. Der Status jedes Dokuments aktualisiert sich, sobald es fertig ist.',
      reindexFailed: 'Neuindizierung konnte nicht gestartet werden. Bitte versuchen Sie es erneut.',
      knowledgeTitle: 'Wissensbasis',
      knowledgeDescription: 'Was {productName} aus den Dokumenten dieses Projekts gelesen hat.',
      knowledgeLink: 'Wissensbasis öffnen',
      inboundMailTitle: 'E-Mail-Adresse des Projekts',
    },
  },
}
