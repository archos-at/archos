import type { en } from '../../en'

export const mail: typeof en.helpPages.features.mail = {
  inbox: {
    summary: 'E-Mails zum Projekt an einem Ort prüfen und samt Anhängen richtig ablegen.',
    when: [
      'Am Morgen liegen neue Pläne und Protokolle von der Fachplanung da.',
      'Ein Anhang soll als neue Fassung eines Plans in den richtigen Ordner.',
      'Sie wollen wissen, wer was wann zum Projekt geschickt hat.',
    ],
    steps: [
      'Öffnen Sie in der [[nav.sections.files]] den [[inboundMail.title]] und wählen Sie eine E-Mail.',
      'Passt der Vorschlag, wählen Sie [[inboundMail.filing.fileNow]].',
      'Sonst gehen Sie mit [[inboundMail.filing.open]] die Schritte durch und bestimmen Ordner und Text selbst.',
      'E-Mails, die nicht ins Projekt gehören, verwerfen Sie.',
    ],
    ask: 'Leg die neuen E-Mails im Projekt ab und sag mir, wo du nicht sicher bist.',
  },
  address: {
    summary: 'Jedem Projekt eine eigene E-Mail-Adresse geben, damit Post dorthin direkt im Projekt landet.',
    when: [
      'Ein Projekt beginnt, und Fachplanung und Firmen sollen wissen, wohin sie schicken.',
      'Sie leiten eine wichtige E-Mail aus Ihrem Postfach ins Projekt weiter.',
      'Die Adresse soll im Adressbuch aller im Büro stehen.',
    ],
    steps: [
      'Öffnen Sie in der [[nav.sections.files]] den [[inboundMail.title]].',
      'Gibt es noch keine Adresse, wählt die Projektverwaltung [[inboundMail.address.create]].',
      'Kopieren Sie die Adresse über [[inboundMail.header.addressButton]] und [[inboundMail.header.addressCopy]].',
      'Senden oder leiten Sie E-Mails an diese Adresse.',
    ],
    ask: 'Wie lautet die E-Mail-Adresse dieses Projekts?',
  },
  parties: {
    summary: 'Festhalten, für welche Projektbeteiligten ein Absender schreibt, damit jede E-Mail gleich zugeordnet ist.',
    when: [
      'Zum ersten Mal schreibt jemand vom Statikbüro, und die Adresse sagt nichts.',
      'Eine Firma schreibt von mehreren Adressen derselben Domain.',
      'Später wollen Sie wissen, von welcher Seite eine Zusage kam.',
    ],
    steps: [
      'Öffnen Sie im [[inboundMail.title]] eine wartende E-Mail.',
      'Wählen Sie beim Absender [[inboundMail.party.ask]].',
      'Wählen Sie eine vorhandene Partei oder geben Sie Name und Rolle ein und wählen [[inboundMail.party.create]].',
    ],
    ask: 'Ordne die Absenderadresse dieser E-Mail dem Statikbüro als Projektbeteiligten zu.',
  },
  topics: {
    summary: 'E-Mails zu einer Sache über alle Verläufe sammeln und den vereinbarten Stand festhalten.',
    when: [
      'Die Lastannahme im Dachgeschoß wird in mehreren E-Mail-Verläufen besprochen.',
      'Vor der Baubesprechung wollen Sie nachlesen, was zu den Fenstern zugesagt wurde.',
      'Ein Stand ist vereinbart und soll mit der Stelle aus der E-Mail belegt sein.',
    ],
    steps: [
      'Öffnen Sie einen E-Mail-Verlauf in der [[nav.sections.files]].',
      'Wählen Sie [[mailTopics.chips.add]] und suchen Sie ein Thema oder benennen Sie ein neues.',
      'Klicken Sie das Thema an, um alle zugeordneten E-Mails zu sehen.',
      'Mit [[mailTopics.agreements.quoteMail]] halten Sie fest, was vereinbart wurde.',
    ],
    ask: 'Fass zusammen, was zu den Fenstern in den E-Mails dieses Projekts vereinbart wurde.',
  },
  archive_import: {
    summary: 'Ein altes Outlook-Archiv ins Projekt holen, mit Anhängen in Ordnern und Texten in E-Mail-Verläufen.',
    when: [
      'Ein laufendes Projekt soll mit seinem ganzen Schriftverkehr ins Büro übernommen werden.',
      'Jemand verlässt das Team, und die Projektpost liegt nur in einem Postfach.',
      'Für eine Nachforderung brauchen Sie E-Mails aus den letzten Jahren.',
    ],
    steps: [
      'Öffnen Sie die [[nav.sections.files]] Ihres Projekts und wählen Sie [[files.add.label]].',
      'Wählen Sie [[files.upload.importMailArchive]] und dann eine PST- oder OST-Datei.',
      'Lassen Sie den Import laufen und öffnen Sie danach den angelegten Ordner.',
      'Den Import kann starten, wer im Projekt Dateien ablegen darf.',
    ],
  },
}
