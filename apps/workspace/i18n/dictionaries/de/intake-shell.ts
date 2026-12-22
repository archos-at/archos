import type { en } from '../en'

export const intakeShell: typeof en.intakeShell = {
  head: {
    eyebrow: 'Einrichtung',
    later: 'Später fortsetzen',
    laterAria: 'Die Einrichtung schließen. Die Auswertung läuft weiter, die Einrichtung wartet in der Seitenleiste.',
    stepMenu: 'Schritt {current} von {total}: {step}. Anderen Schritt wählen',
  },
  steps: {
    label: 'Schritte der Einrichtung',
    progress: 'Schritt {current} von {total}',
    project: 'Projekt',
    filing: 'Ablage',
    reading: 'Erfassung',
    questions: 'Rückfragen',
    profile: 'Steckbrief',
  },
  footer: {
    next: 'Weiter zu {step}',
  },
  notes: {
    documents: '{count, plural, one {# Dokument} other {# Dokumente}}',
    read: '{count} ausgewertet',
    readOf: '{read} von {total} ausgewertet',
    failed: 'unterbrochen',
    open: '{count} offen',
    values: '{count, plural, one {# Wert} other {# Werte}}',
    done: 'abgeschlossen',
  },
  sheet: {
    title: 'Einrichtung von {project}',
  },
  entry: {
    label: 'Einrichtung',
    position: '{current} von {total}',
    aria: 'Einrichtung fortsetzen, Schritt {current} von {total}: {step}',
    ariaResume: 'Einrichtung fortsetzen',
    ariaActivity: 'Einrichtung öffnen: {status}',
  },
  activity: {
    uploading: 'Wird hochgeladen …',
    analyzing: 'Wird ausgewertet …',
    ready: 'Auswertung fertig',
    failed: 'Auswertung unterbrochen',
  },
  ended: {
    uploadsFailed: '{count, plural, one {# Datei wurde} other {# Dateien wurden}} nicht hochgeladen',
    ready: 'Die Unterlagen von {project} sind ausgewertet',
    questions: '{count, plural, one {# Rückfrage ist} other {# Rückfragen sind}} noch offen.',
    noQuestions: 'Keine Rückfragen offen. Der Steckbrief kann geprüft werden.',
    failed: 'Die Auswertung von {project} wurde unterbrochen',
    failedNote: 'Was bis dahin gefunden wurde, bleibt.',
    open: 'Fortsetzen',
  },
  resume: {
    paused: 'Einrichtung: {step}',
    position: 'Schritt {current} von {total}',
    open: 'Einrichtung noch nicht abgeschlossen',
    openNote: 'Weiter, wo Sie aufgehört haben',
    questions: '{count, plural, one {# Rückfrage offen} other {# Rückfragen offen}}',
    documents: '{read} von {total} Dokumenten für den Steckbrief ausgewertet',
    continue: 'Fortsetzen',
  },
  overview: {
    reading: '{productName} wertet noch aus',
    questions: '{count, plural, one {# Rückfrage offen} other {# Rückfragen offen}}',
    review: 'Steckbrief zu prüfen',
  },
}
