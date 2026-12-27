import type { en } from '../en'

export const intakeShell: typeof en.intakeShell = {
  head: {
    eyebrow: 'Einrichtung',
    later: 'Später fortsetzen',
    laterNote: 'Schließt das Fenster. Die Einrichtung wartet in der Seitenleiste.',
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
    documents: '{count, plural, one {# Datei} other {# Dateien}}',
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
  },
  resume: {
    paused: 'Einrichtung: {step}',
    position: 'Schritt {current} von {total}',
    open: 'Einrichtung noch nicht abgeschlossen',
    openNote: 'Weiter, wo Sie aufgehört haben',
    questions: '{count, plural, one {# Rückfrage offen} other {# Rückfragen offen}}',
    documents: '{read} von {total} Dokumenten für den Steckbrief ausgewertet',
    continue: 'Fortsetzen',
    reading: 'Unterlagen werden gelesen',
    read: 'Unterlagen sind gelesen',
    startNote: 'Erste Fragen und Angaben zum Projekt',
    start: 'Öffnen',
  },
  overview: {
    profile: 'Angaben zum Projekt',
    reading: '{productName} wertet noch aus',
    questions: '{count, plural, one {# Rückfrage offen} other {# Rückfragen offen}}',
    review: 'Steckbrief zu prüfen',
  },
}
