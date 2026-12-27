import type { en } from '../../en'

export const team: typeof en.helpPages.features.team = {
  sharing: {
    summary: 'Einen Chat samt seinen Antworten mit Kolleginnen und Kollegen teilen.',
    when: [
      'Sie haben mit {productName} einen Widerspruch zwischen zwei Plänen geklärt, und die Bauleitung soll ihn nachlesen können.',
      'Sie übergeben ein Projekt für die Urlaubszeit und wollen, dass die Vertretung an Ihrem Chat weiterarbeiten kann.',
    ],
    steps: [
      'Öffnen Sie den Chat und wählen Sie oben [[collaboration.sharing.action]].',
      'Suchen Sie die Person und wählen Sie [[collaboration.sharing.invite.submit]].',
      'Legen Sie fest, ob sie nur lesen oder auch mitschreiben kann.',
      'Im selben Fenster können Sie auch den Link weitergeben. Er öffnet den Chat nur für Personen mit Zugriff.',
    ],
    ask: 'Teil diesen Chat mit meiner Projektleitung, sie soll auch mitschreiben können.',
  },
  mentions_assignments: {
    summary: 'Jemanden direkt um eine Antwort bitten oder für eine Datei zuständig machen.',
    when: [
      'Sie wissen nicht, was mit dem Bauherrn zum Fliesenspiegel vereinbart wurde, und Ihr Kollege schon.',
      'Ein Plan vom Fachplaner ist gekommen, und jemand muss ihn durchsehen.',
    ],
    steps: [
      'Schreiben Sie im Chat ein @ und wählen Sie die Person aus, die antworten soll.',
      'Senden Sie die Nachricht mit Ihrer Frage. Die Person wird darum gebeten zu antworten.',
      'Für eine Datei öffnen Sie sie und wählen dort [[files.preview.peekViews.details]].',
      'Wählen Sie [[files.assignment.assign]] und dann die Person oder [[files.assignment.assignToMe]].',
    ],
    ask: 'Mach mich für den Grundriss Obergeschoß zuständig.',
  },
  inbox: {
    summary: 'An einem Ort sehen, wer auf Sie wartet, was neu ist und worauf Sie selbst warten.',
    when: [
      'Am Morgen wollen Sie wissen, was seit gestern bei Ihnen gelandet ist.',
      'Eine Freigabe kommt gerade ungelegen, soll aber nächste Woche wieder auftauchen.',
      'Der Statiker schuldet Ihnen noch eine Antwort.',
    ],
    steps: [
      'Öffnen Sie [[collaboration.inbox.navLabel]] und wählen Sie einen Eintrag aus.',
      'Mit [[collaboration.inbox.page.go]] kommen Sie an die Stelle, um die es geht.',
      'Stellen Sie den Eintrag auf später oder wählen Sie [[collaboration.inbox.move.done]].',
      'Was Sie von anderen erwarten, steht in einer eigenen Liste, aus der Sie auch erinnern können.',
    ],
    ask: 'Was wartet heute in meinem Postfach auf mich?',
  },
  push: {
    summary: 'Am Handy oder Rechner eine Mitteilung bekommen, sobald etwas in Ihrem Postfach landet.',
    when: [
      'Sie sind auf der Baustelle und warten auf eine Freigabe aus dem Büro.',
      'Ein längerer Auftrag läuft, und Sie wollen nicht nachsehen müssen, ob er fertig ist.',
    ],
    steps: [
      'Öffnen Sie {productName} auf dem Gerät, das Sie benachrichtigen soll, und gehen Sie in Ihr Profil.',
      'Schalten Sie [[notifications.device.label]] ein und erlauben Sie die Mitteilungen im Browser.',
      'Auf iPhone und iPad fügen Sie {productName} vorher zum Home-Bildschirm hinzu und öffnen es von dort.',
      'Im Postfach legen Sie unter [[notifications.rules.open]] fest, wofür Sie eine Mitteilung bekommen.',
    ],
  },
}
