import type { en } from '../en'

export const runs: typeof en.runs = {
  phase: {
    planning: 'Planen',
    researching: 'Recherchieren',
    checking: 'Prüfen',
    writing: 'Schreiben',
    filed: 'Abgelegt',
  },
  status: {
    created: 'Wird gestartet',
    running: 'Läuft',
    waiting: 'Wartet auf Sie',
    done: 'Fertig',
    failed: 'Fehlgeschlagen',
    cancelled: 'Abgebrochen',
    interrupted: 'Unterbrochen',
  },
  line: {
    waiting: 'Antworten Sie unten im Verlauf',
    doneFiled: 'Bericht abgelegt in Projekt › Berichte',
    doneInline: 'Der Bericht liegt hier im Verlauf',
    doneAbove: 'Der Bericht steht oben',
    failed: 'Fehlgeschlagen: {reason}',
    cancelled: 'auf Ihren Wunsch beendet',
    interrupted: 'Bericht aus dem Vorhandenen geschrieben',
  },
  completedBefore: 'Bis dahin: {phases}',
  completedBeforeTallies: '{phase} ({rounds}, {docs})',
  step: {
    fallback: 'Recherche-Runde {n}',
    round: 'Runde {n}',
    repeat: 'bereits gelesen',
    openPoints: 'Offen:',
    findings: 'Bisher belegt',
  },
  phaseLine: {
    planning: 'Rechercheplan erstellt',
    checking: 'Zitate gegen die Quellen geprüft',
    checkingLive: 'Zitate werden gegen die Quellen geprüft',
    writing: 'Bericht geschrieben',
    writingLive: 'Bericht wird geschrieben',
  },
  tallies: {
    rounds: '{count, plural, one {# Runde} other {# Runden}}',
    docs: '{count, plural, one {# Dokument} other {# Dokumente}}',
    findings: '{count, plural, one {# Befund} other {# Befunde}}',
  },
  action: {
    openInProject: 'Im Projekt anzeigen',
    openInThread: 'Im Verlauf öffnen',
    cancel: 'Abbrechen',
  },
  documents: {
    listFailed: 'Die Dokumente konnten nicht geladen werden. Versuchen Sie es noch einmal.',
    receiptLabel: 'Für diesen Lauf benannte Unterlagen',
    receipt: '{read} von {total} benannten Unterlagen gelesen',
    unread: 'nicht gelesen',
    open: '{name} öffnen',
  },
  cancel: {
    confirmTitle: 'Lauf abbrechen?',
    confirmBody:
      '{productName} hört dort auf, wo es gerade ist. Was bis dahin recherchiert wurde, bleibt im Block stehen; der Bericht wird nicht mehr geschrieben.',
    confirm: 'Lauf abbrechen',
    keep: 'Weiterlaufen lassen',
  },
  review: {
    acceptedAnon: 'Angenommen',
    rejected: 'Zurückgeschickt: {reason}',
    rejectedAnon: 'Zurückgeschickt',
  },
  block: {
    aria: 'Lauf {title}: {status}',
    toggle: 'Verlauf des Laufs ein- oder ausblenden',
    untitled: 'Lauf',
    elapsedAria: 'Laufzeit {elapsed}',
  },
}
