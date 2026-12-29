import type { en } from '../en'

export const jobs: typeof en.jobs = {
  title: 'Automatisierungen',
  backToList: 'Zurück zur Liste',
  loadError: 'Die Automatisierungen konnten nicht geladen werden.',
  tryAgain: 'Erneut versuchen',

  list: {
    heading: 'Automatisierungen',
    empty: {
      title: 'Noch keine Automatisierungen',
      description:
        'Eine Automatisierung ist Arbeit für {productName}, mit oder ohne Rhythmus. Einmal schreiben, festlegen, wann sie läuft — und {productName} recherchiert und legt den Bericht ab, während Sie woanders sind.',
      action: 'Neue Automatisierung',
    },
    manualOnly: 'Nur manuell',
    onceOn: 'Einmal am {time}',
    onceDone: 'Erledigt',
    nextRun: 'Nächster {time}',
    lastRun: 'Letzter {time}',
    neverRun: 'Noch nie gelaufen',
    disabled: 'Pausiert',
    enableAria: 'Automatisierung „{name}“ fortsetzen',
    disableAria: 'Automatisierung „{name}“ pausieren',
    toggleError: 'Die Automatisierung konnte nicht geändert werden. Bitte versuchen Sie es erneut.',
    withSkill: 'Skill: {name}',
    noSkill: 'Kein Skill',
    output: {
      chat: 'Chat',
    },
  },


  actions: {
    edit: 'Bearbeiten',
    runNow: 'Jetzt ausführen',
    delete: 'Löschen',
  },


  schedule: {
    frequency: {
      hourly: 'Stündlich',
      daily: 'Täglich',
      weekly: 'Wöchentlich',
      monthly: 'Monatlich',
    },
    summaryHourly: 'Stündlich zur Minute {minute}',
    summaryDaily: 'Täglich um {time} Uhr',
    summaryWeekly: 'Jeden {weekday} um {time} Uhr',
    summaryWeekdays: 'Montag bis Freitag um {time} Uhr',
    summaryMonthly: 'Monatlich am {day}. um {time} Uhr',
    summaryCustom: 'Nach eigenem Zeitplan ({cron})',
    inTimezone: '{summary} · {timezone}',
  },

  run: {
    submitted: 'Gestartet.',
    submittedDetail: 'Er läuft jetzt – verfolgen Sie ihn unter Automatisierungen.',
    skipped: 'Übersprungen',
    error: 'Das konnte nicht gestartet werden. Bitte versuchen Sie es erneut.',
    disabled: 'Setzen Sie die Automatisierung fort, bevor Sie sie ausführen.',
  },

  deleteDialog: {
    title: '„{name}“ löschen?',
    description: 'Es startet kein neuer Lauf mehr. Die bisherigen Chats bleiben im Projekt.',
    confirm: 'Löschen',
    cancel: 'Abbrechen',
    error: 'Die Automatisierung konnte nicht gelöscht werden. Bitte versuchen Sie es erneut.',
  },

  builder: {
    stepsLabel: 'Schritte',
    stepProgress: 'Schritt {current} von {total}',
    steps: {
      task: 'Automatisierung',
      schedule: 'Wann',
      review: 'Prüfen',
      taskTitle: 'Was soll {productName} tun?',
      taskHint:
        'Schreiben Sie den Auftrag wie eine Nachricht im Chat. Nennen Sie alles Nötige, denn Ihre anderen Chats liest {productName} dabei nicht mit.',
      scheduleTitle: 'Wann soll die Automatisierung laufen?',
      scheduleHint: 'Einmal, regelmäßig oder nur, wenn Sie sie selbst starten.',
      reviewTitle: 'Passt das so?',
      reviewHint: 'Noch ist nichts gespeichert.',
    },
    next: 'Weiter',
    back: 'Zurück',
    cancel: 'Abbrechen',
    create: 'Automatisierung anlegen',
    save: 'Automatisierung speichern',
    saving: 'Wird gespeichert …',

    nameLabel: 'Name',
    namePlaceholder: 'z. B. Wöchentlicher OIB-Brandschutz-Scan',
    nameHint: 'So heißt die Automatisierung in der Liste. Bleibt das Feld leer, wird die erste Zeile des Auftrags zum Namen.',
    nameRequired: 'Ein Name ist erforderlich.',
    nameTooLong: 'Der Name ist zu lang (max. 200 Zeichen).',

    promptLabel: 'Auftrag',
    promptPlaceholder:
      'Prüfe die aktuellen Projektunterlagen auf offene Brandschutzpunkte und nenne jede Abweichung mit der OIB-Fundstelle.',
    promptHint: 'Diesen Auftrag bekommt {productName} bei jedem Lauf.',
    promptRequired: 'Schreiben Sie einen Auftrag.',
    promptTooLong: 'Der Auftrag ist zu lang (max. 8000 Zeichen).',

    advancedSources: 'Datenquellen',
    advancedSchedule: 'Zeitzone und eigener Zeitplan',

    sourcesSection: 'Datenquellen',
    sourcesSummary: '{count, plural, one {# zusätzliche Quelle} other {# zusätzliche Quellen}}',
    knowledgeAlways: 'Projektdokumente, OIB-Wissensbasis & RIS-Rechtstexte — jedes Mal dabei',
    additionalSourcesLabel: 'Zusätzliche Quellen',
    sourcesHint:
      'Quellen über die Wissensbasis hinaus. Nichts angehakt heißt: alle verfügbaren Quellen sind erlaubt.',
    sourcesAll: 'Alle verfügbaren Quellen',
    sourcesLoading: 'Quellen werden geladen …',
    sourcesError: 'Quellen konnten nicht geladen werden — die Automatisierung nutzt alle verfügbaren.',

    scheduleSection: 'Wann',
    cadence: {
      label: 'Wann soll die Automatisierung laufen',
      once: 'Einmal',
      onceHint: 'An einem Datum, das Sie festlegen. Danach ist sie erledigt.',
      recurring: 'Wiederkehrend',
      recurringHint: 'Zum Beispiel jeden Montag, bis Sie sie pausieren.',
      manual: 'Nur manuell',
      manualHint: 'Läuft nur, wenn Sie „Jetzt ausführen“ drücken.',
    },
    dueAtLabel: 'Datum und Uhrzeit',
    dueAtHint: 'Nach Ihrer Ortszeit. Die Automatisierung läuft genau einmal.',
    dueAtRequired: 'Datum und Uhrzeit wählen',
    presetLabel: 'Wie oft',
    timeLabel: 'Uhrzeit',
    minuteLabel: 'Minute',
    minutePast: '{minute} Minuten nach der vollen Stunde',
    weekdayLabel: 'Wochentage',
    weekdayHint: 'Wählen Sie einen oder mehrere Tage.',
    monthDayLabel: 'Tag im Monat',
    monthDayValue: '{day}.',
    upcomingLabel: 'Nächste Termine',
    upcomingNone: 'Mit diesen Angaben startet die Automatisierung nie von selbst.',

    customCronLabel: 'Eigenen Zeitplan als Cron-Ausdruck schreiben',
    customCronHint: 'Für Rhythmen, die die vier Optionen oben nicht abbilden.',
    cronLabel: 'Cron-Ausdruck',
    cronPlaceholder: '0 6 * * 1',
    cronHint: 'Fünf Felder: Minute Stunde Tag-des-Monats Monat Wochentag.',
    cronInvalid: 'Bitte einen gültigen 5-Feld-Cron-Ausdruck eingeben.',
    timezoneLabel: 'Zeitzone',
    timezoneHint: 'Die Automatisierung startet nach der Uhr dieser Zeitzone, auch nach der Zeitumstellung.',

    enabledLabel: 'Aktiv',
    enabledHint: 'Eine pausierte Automatisierung startet nicht, auch nicht von Hand.',

    reviewSentence: '{cadence} schreibt {productName} einen Bericht. Sie finden ihn dann bei dieser Automatisierung.',
    reviewSentenceOnce: 'Einmal am {dueAt} schreibt {productName} einen Bericht. Sie finden ihn dann bei dieser Automatisierung.',
    reviewSentenceManual:
      'Jedes Mal, wenn Sie „Jetzt ausführen“ drücken, schreibt {productName} einen Bericht. Sie finden ihn dann bei dieser Automatisierung.',
    reviewSentenceSkill: 'Dabei arbeitet {productName} mit {skill}.',

    createAndRun: 'Anlegen und jetzt ausführen',
    saveAndRun: 'Speichern und jetzt ausführen',
    runNowFailed: 'Die Automatisierung ist gespeichert, der erste Lauf konnte nicht gestartet werden.',

    createSuccess: 'Automatisierung angelegt.',
    updateSuccess: 'Automatisierung gespeichert.',
    saveError: 'Die Automatisierung konnte nicht gespeichert werden. Bitte versuchen Sie es erneut.',

    preview: {
      title: 'Auftrag ansehen',
      subtitle:
        'Diesen Text bekommt {productName} bei jedem Lauf, dazu die Grundlage und Ihre Entscheidungen zu früheren Läufen.',
    },
  },
}
