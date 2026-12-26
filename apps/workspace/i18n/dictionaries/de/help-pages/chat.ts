import type { en } from '../../en'

export const chat: typeof en.helpPages.features.chat = {
  ask: {
    summary: 'Arbeit an {productName} übergeben, vom Bericht aus Projektunterlagen bis zur wiederkehrenden Aufgabe, und das Ergebnis im Chat bekommen.',
    when: [
      'Nach der Baubesprechung liegen Notizen und Fotos da, und das Protokoll soll noch heute an alle.',
      'Ein Stapel neuer Pläne und Schreiben ist eingelangt und gehört gelesen und eingeordnet.',
      'Jeden Freitag braucht der Bauherr einen Überblick über den Stand, und Sie wollen ihn nicht jedes Mal selbst zusammentragen.',
    ],
    steps: [
      'Öffnen Sie im Projekt den [[nav.sections.chat]].',
      'Schreiben Sie in einem Satz, was entstehen soll, woraus und für wen, und legen Sie fehlende Dateien dazu.',
      'Fragt {productName} nach, wählen Sie eine Antwort oder schreiben Sie Ihre eigene.',
      'Prüfen Sie das Ergebnis und sagen Sie im selben Chat, was anders sein soll.',
      'Soll etwas regelmäßig passieren, sagen Sie dazu, wie oft, und {productName} legt dafür eine Aufgabe an.',
    ],
    ask: 'Schreib aus den Protokollen der letzten drei Baubesprechungen einen Statusbericht für den Bauherrn und wiederhole das jeden Freitag.',
  },
  sources: {
    summary: 'Zur Stelle im Dokument oder Plan springen, auf die sich eine Antwort stützt.',
    when: [
      'Sie wollen eine Aussage nachlesen, bevor Sie sie an den Bauherrn weitergeben.',
      'Die Antwort nennt ein Maß, und Sie wollen sehen, wo es im Plan steht.',
    ],
    steps: [
      'Klicken Sie in der Antwort auf eine Quellennummer, um die Fundstelle zu sehen.',
      'Mit [[chat.citationPeek.openAtPage]] öffnet sich das Dokument genau dort.',
      'Dort können Sie das Dokument auch herunterladen.',
    ],
    ask: 'Zeig mir im Grundriss Erdgeschoß, wo die Haustechnik untergebracht ist.',
  },
  similar_passages: {
    summary: 'Zu einer markierten Textstelle nachsehen, wo das Büro dasselbe schon behandelt hat.',
    when: [
      'Eine Auflage im Bescheid kommt Ihnen aus einem früheren Projekt bekannt vor.',
      'Sie schreiben eine Ausschreibung und suchen, wie das Büro eine Position zuletzt formuliert hat.',
    ],
    steps: [
      'Öffnen Sie ein PDF und markieren Sie die Stelle mit der Maus.',
      'Wählen Sie [[knowledge.viewer.findSimilar]].',
      'Die Treffer stehen nach Projekten geordnet daneben, und [[knowledge.similar.open]] führt zur jeweiligen Stelle.',
    ],
  },
  feedback: {
    summary: 'Mit einem Klick melden, ob eine Antwort geholfen hat, und sagen, was gefehlt hat.',
    when: [
      'Ein Bericht trifft genau, was Sie gebraucht haben.',
      'Eine Antwort hat den falschen Plan herangezogen.',
    ],
    steps: [
      'Klicken Sie unter der Antwort auf Daumen hoch oder Daumen runter.',
      'Bei Daumen runter wählen Sie, was das Problem war.',
      'Wenn Sie mögen, beschreiben Sie, was in der Antwort hätte stehen sollen, und wählen [[chat.feedback.commentSubmit]].',
    ],
  },
  export: {
    summary: 'Eine Antwort mit oder ohne Quellen mitnehmen, als Seite behalten oder als Word-Dokument ausgeben.',
    when: [
      'Eine Zusammenfassung soll in eine E-Mail an den Bauherrn.',
      'Ein Prüfergebnis gehört zum Projekt und soll nicht im Chat verschwinden.',
    ],
    steps: [
      'Unter der Antwort kopieren Sie den Text über das Kopiersymbol und wählen bei Antworten mit Quellen [[chat.answerActions.copyMenuWithSources]] oder [[chat.answerActions.copyMenuPlain]].',
      'Über die Schaltfläche zum Speichern als Seite behalten Sie die Antwort im Projekt.',
      'Für eine Word-Datei bitten Sie {productName} im Chat darum.',
    ],
    ask: 'Gib mir deine letzte Antwort als Word-Dokument.',
  },
  views: {
    summary: 'Ergebnisse als anschauliche Ansicht direkt im Chat sehen, vergrößern und herunterladen.',
    when: [
      'Eine lange Flächenaufstellung wird als Fließtext unübersichtlich.',
      'Sie wollen dem Bauherrn Varianten nebeneinander zeigen.',
    ],
    steps: [
      'Bitten Sie im Chat um eine Übersicht als Ansicht.',
      'Die Ansicht erscheint in der Antwort, und über die Symbole oben rechts öffnen Sie sie im [[common.htmlView.fullscreen]].',
      'Dort wählen Sie [[common.htmlView.download]], um sie zu speichern.',
    ],
    ask: 'Stell die Nutzflächen je Geschoß als übersichtliche Ansicht mit Balken dar.',
  },
  attachments: {
    summary: 'Dateien und Fotos direkt in den Chat legen und damit arbeiten lassen.',
    when: [
      'Ein Fachplaner schickt ein Gutachten, und Sie wollen das Wichtigste daraus wissen.',
      'Von der Baustelle haben Sie Fotos, die ins Protokoll gehören.',
    ],
    steps: [
      'Ziehen Sie die Dateien in den Chat oder wählen Sie sie über die Schaltfläche zum Anhängen im Eingabefeld.',
      'In einem Projektchat kommen sie in die Projektablage, in Ihrem persönlichen Chat gehören sie nur zu diesem Chat.',
      'Schreiben Sie dazu, was damit geschehen soll, und senden Sie die Nachricht.',
    ],
    ask: 'Lies das angehängte Brandschutzkonzept und schreib mir heraus, was wir in den Plänen noch ändern müssen.',
  },
  dictation: {
    summary: 'Eine Nachricht einsprechen, statt sie zu tippen.',
    when: [
      'Sie stehen auf der Baustelle und haben nur eine Hand frei.',
      'Nach dem Termin wollen Sie Ihre Eindrücke erzählen, bevor Sie sie vergessen.',
    ],
    steps: [
      'Klicken Sie im Eingabefeld auf das Mikrofon mit dem Namen [[chat.dictation.start]] und erlauben Sie den Zugriff.',
      'Sprechen Sie frei und wählen Sie dann [[chat.dictation.stop]].',
      'Lesen Sie den Text im Eingabefeld durch und senden Sie ihn.',
    ],
  },
  skills: {
    summary: 'Eine Arbeit nach der Vorgehensweise erledigen lassen, die Sie oder das Büro festgelegt haben.',
    when: [
      'Besprechungsprotokolle sollen im Büro immer gleich aufgebaut sein.',
      'Eine Planprüfung vor der Abgabe folgt jedes Mal derselben Liste.',
    ],
    steps: [
      'Tippen Sie im Eingabefeld einen Schrägstrich und wählen Sie den Skill aus der Liste.',
      'Schreiben Sie dazu, was zu tun ist, und senden Sie die Nachricht.',
      'Unter der Antwort sehen Sie, welche Skills verwendet wurden.',
    ],
    ask: 'Schreib aus meinen Notizen das Besprechungsprotokoll so, wie wir es im Büro immer machen.',
  },
  proposals: {
    summary: 'Prüfen, was {productName} ändern möchte, und es übernehmen oder verwerfen.',
    when: [
      '{productName} schlägt vor, neu eingelangte Dateien umzubenennen und einzuordnen.',
      'Aus einem Gespräch ergibt sich eine neue Angabe für den Steckbrief.',
    ],
    steps: [
      'Lesen Sie die Karte in der Antwort und sehen Sie nach, was sich ändern würde.',
      'Wählen Sie [[chat.cards.proposalReceipt.accept]] oder [[chat.cards.proposalReceipt.reject]].',
      'Bei mehreren Vorschlägen auf einmal gibt es auch [[chat.cards.operationProposal.group.acceptAll]].',
    ],
    ask: 'Schlag mir vor, wie wir die neuen Dateien benennen und in die Ordner einordnen.',
  },
  research: {
    summary: 'Berichte aus früheren Tiefenrecherchen wiederfinden und lesen.',
    when: [
      'Sie brauchen einen Bericht, den jemand vor Wochen erstellen ließ.',
      'Vor einer Entscheidung wollen Sie nachlesen, was damals geprüft wurde.',
    ],
    steps: [
      'Neue Tiefenrecherchen werden nicht mehr gestartet, stellen Sie lange Fragen einfach im Chat.',
      'Öffnen Sie [[nav.allChats]] in der Seitenleiste.',
      'Gibt es ältere Recherchen, zeigt der Filter für Deep Research genau diese.',
      'Öffnen Sie den Chat, um den Bericht zu lesen.',
    ],
  },
}
