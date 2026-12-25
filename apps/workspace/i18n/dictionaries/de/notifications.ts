import type { en } from '../en'

export const notifications: typeof en.notifications = {
  title: 'Benachrichtigungen',
  description:
    '{productName} meldet sich auf diesem Gerät, sobald etwas in Ihrem Postfach landet, auch wenn {productName} nicht geöffnet ist.',
  push: {
    genericTitle: 'Neue Nachricht in {productName}',
  },
  device: {
    label: 'Auf diesem Gerät benachrichtigen',
    hint: 'Ihr Browser fragt einmal nach der Erlaubnis. Hier schalten Sie es jederzeit wieder aus; beim Abmelden wird es auf diesem Gerät ebenfalls ausgeschaltet.',
    turnOn: 'Einschalten',
    turnOff: 'Ausschalten',
    working: 'Einen Moment …',
    on: 'Für dieses Gerät eingeschaltet',
    failed: 'Die Benachrichtigungen konnten nicht eingeschaltet werden. Bitte versuchen Sie es erneut.',
    removeFailed: 'Das Gerät konnte nicht entfernt werden. Bitte versuchen Sie es erneut.',
  },
  states: {
    unsupported: {
      title: 'Dieser Browser kann keine Benachrichtigungen anzeigen',
      body: 'Verwenden Sie eine aktuelle Version von Chrome, Edge, Firefox oder Safari, um hier benachrichtigt zu werden.',
    },
    denied: {
      title: 'Benachrichtigungen sind für {productName} blockiert',
      body: 'Erlauben Sie sie im Browser: Öffnen Sie neben der Adresse die Website-Einstellungen (Schloss-Symbol), stellen Sie „Benachrichtigungen“ auf „Zulassen“ und laden Sie diese Seite neu.',
    },
    needsInstall: {
      title: 'Zuerst zum Home-Bildschirm hinzufügen',
      body: 'Auf iPhone und iPad funktionieren Benachrichtigungen nur für eine installierte App. Tippen Sie in Safari auf „Teilen“ und wählen Sie „Zum Home-Bildschirm“. Öffnen Sie {productName} von dort und schalten Sie sie hier ein.',
    },
  },
  devices: {
    loadFailed: 'Ihre Geräte konnten nicht geladen werden.',
    title: 'Ihre Geräte',
    empty: 'Noch kein Gerät erhält Benachrichtigungen.',
    thisDevice: 'Dieses Gerät',
    lastDelivered: 'Zuletzt benachrichtigt {time}',
    neverDelivered: 'Noch nichts zugestellt',
    remove: 'Entfernen',
    removeLabel: '{device} entfernen',
  },
  rules: {
    open: 'Was landet hier?',
    title: 'Was in Ihrem Postfach landet',
    description: 'Wofür jemand Sie braucht, kommt immer an. Alles andere entscheiden Sie. Was Sie abschalten, geht nicht verloren: Es liegt unter „Erledigt“.',
    off: 'Aus',
    inbox: 'Postfach',
    push: 'Mit Mitteilung',
    always: 'Kommt immer an',
    noDevice: 'Auf diesem Gerät sind Mitteilungen noch aus.',
    loadFailed: 'Ihre Einstellungen konnten nicht geladen werden.',
  },
  places: {
    title: 'Ein Eintrag steht immer an genau einem Ort',
    todo: {
      label: 'Zu erledigen',
      hint: 'Jemand braucht Sie. Verschwindet von selbst, sobald es geklärt ist.',
    },
    news: {
      label: 'Neuigkeiten',
      hint: 'Gut zu wissen, niemand wartet.',
    },
    later: {
      label: 'Später',
      hint: 'Von Ihnen verschoben. Kommt zum gewählten Zeitpunkt zurück, oder früher, wenn sich etwas tut.',
    },
    done: {
      label: 'Erledigt',
      hint: 'Von Ihnen erledigt oder von selbst geklärt. Sie können es zurückholen; tut sich etwas Neues, kommt es wieder.',
    },
  },
  categories: {
    requests: {
      label: 'Anfragen an Sie',
      hint: 'Jemand fragt Sie oder weist Ihnen eine Anmerkung zu, {productName} hat eine Rückfrage, etwas wartet auf Ihre Entscheidung.',
    },
    results: {
      label: 'Ergebnisse',
      hint: 'Fertige Hintergrundarbeit, was dabei schiefging, und Antworten auf Ihre Fragen und Anmerkungen.',
    },
    access: {
      label: 'Zugriff und Zuweisungen',
      hint: 'Ein Chat wird mit Ihnen geteilt, Sie kommen in ein Projekt, Ihnen wird eine Datei zugewiesen.',
    },
    activity: {
      label: 'Aktivität',
      hint: 'Neue Nachrichten in Chats, fertige Uploads, neue Fassungen und Anmerkungen in Dokumenten, denen Sie folgen.',
    },
    office: {
      label: 'Hinweise zum Büro',
      hint: 'Knapper Speicher, Rückmeldungen aus dem Büro, geänderte Brandschutzangaben.',
    },
  },
  preview: {
    label: 'Inhalt auf dem Sperrbildschirm zeigen',
    hint: 'Ausgeschaltet steht dort nur, dass etwas eingegangen ist, ohne Namen und Betreff.',
  },
  preferencesFailed: 'Ihre Auswahl konnte nicht gespeichert werden. Bitte versuchen Sie es erneut.',
  prompt: {
    title: 'Bei Neuem benachrichtigt werden?',
    body: '{productName} meldet sich auf diesem Gerät, wenn jemand Sie braucht.',
    turnOn: 'Einschalten',
    dismiss: 'Nicht jetzt',
    blocked: 'Benachrichtigungen sind blockiert – so schalten Sie sie ein',
  },
  offer: {
    mentioned: '{actor} hat Sie erwähnt. Möchten Sie auf diesem Gerät benachrichtigt werden?',
    actor: '{actor} braucht Sie in {productName}. Möchten Sie auf diesem Gerät benachrichtigt werden?',
    someone: 'Jemand braucht Sie in {productName}. Möchten Sie auf diesem Gerät benachrichtigt werden?',
    piloti: '{productName} hat eine Rückfrage an Sie. Möchten Sie auf diesem Gerät benachrichtigt werden?',
    turnOn: 'Einschalten',
    notNow: 'Nicht jetzt',
  },
}
