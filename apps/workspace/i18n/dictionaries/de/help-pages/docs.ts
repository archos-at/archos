import type { en } from '../../en'

export const docs: typeof en.helpPages.features.docs = {
  project_files: {
    summary: 'Alle Pläne, Bescheide und Fotos eines Projekts an einem Ort ablegen.',
    when: [
      'Ein Fachplaner schickt einen Ordner voller Pläne, und alle im Büro sollen sie finden.',
      'Sie kommen von der Baustelle und wollen die Fotos gleich im Projekt haben.',
      'Sie brauchen ein Gutachten, das jemand anderer hochgeladen hat.',
    ],
    steps: [
      'Öffnen Sie in Ihrem Projekt [[nav.sections.files]].',
      'Über [[files.add.label]] laden Sie Dateien oder ganze Ordner hoch, oder Sie ziehen sie auf die Seite.',
      '{productName} liest jede Datei, und sobald sie gelesen ist, können Sie Fragen dazu stellen.',
    ],
    ask: 'Welche Unterlagen zum Brandschutz liegen in diesem Projekt?',
  },
  pages: {
    summary: 'Notizen, Protokolle und Berichte direkt im Projekt schreiben und miteinander verknüpfen.',
    when: [
      'Nach der Baubegehung wollen Sie die Feststellungen gleich beim Projekt festhalten.',
      'Ein Protokoll soll auf den Plan und auf die Personen verweisen, um die es geht.',
      'Ihre Notizen liegen noch in Notion und sollen ins Projekt.',
    ],
    steps: [
      'Öffnen Sie [[nav.sections.files]], wählen Sie [[files.add.label]] und dann [[files.add.page]].',
      'Geben Sie der Seite einen Titel und schreiben Sie los, oder beginnen Sie mit einer Vorlage wie [[pages.starters.visit.name]].',
      'Mit „/“ fügen Sie Bausteine ein, mit „@“ verlinken Sie Seiten und Personen.',
    ],
    ask: 'Schreib aus meinen Stichworten eine Seite mit dem Protokoll der Baubesprechung.',
  },
  office_shelf: {
    summary: 'Vorlagen, Details und Unterlagen des Büros für alle Projekte bereithalten.',
    when: [
      'Sie suchen das bewährte Sockeldetail aus einem früheren Projekt.',
      'Eine neue Kollegin braucht die Vorlage für das Baustellenprotokoll.',
      'Ein Merkblatt soll nicht in jedem Projekt neu abgelegt werden.',
    ],
    steps: [
      'Öffnen Sie in der Seitenleiste [[nav.sections.officeShelf]].',
      'Öffnen Sie eine Datei, um sie anzusehen.',
      'Wer die Bürobibliothek verwalten darf, lädt über [[files.add.label]] neue Unterlagen hoch.',
    ],
    ask: 'Haben wir in der Bürobibliothek eine Vorlage für das Baustellenprotokoll?',
  },
  office_server: {
    summary: 'Unterlagen finden und lesen, die auf Ihrem Büroserver liegen, ohne sie hochzuladen.',
    when: [
      'Der Schriftverkehr zum Projekt liegt seit Jahren auf dem Server, und Sie suchen eine Zusage darin.',
      'Sie brauchen den Statikplan im Projekt, aber nicht den ganzen Ordner.',
      'Jemand fragt, was im Bescheid steht, der nur auf dem Server liegt.',
    ],
    steps: [
      'Die Administration verbindet unter Organisation den Büroserver und ordnet den Ordner dem Projekt zu.',
      'Öffnen Sie im Projekt [[nav.sections.files]]. Unter [[fileServer.place.heading]] stehen die Ordner des Projekts.',
      'Öffnen Sie eine Datei, die Sie im Projekt brauchen, oder haken Sie mehrere an. Dann wählen Sie [[fileServer.place.keep]].',
    ],
    ask: 'Such auf dem Büroserver, was zur Tragfähigkeit der Decken vereinbart wurde.',
  },
  personal_shelf: {
    summary: 'Eigene Unterlagen ablegen, die nur Sie sehen.',
    when: [
      'Sie sammeln Skizzen und Notizen, die noch nicht ins Projekt gehören.',
      'Sie wollen ein Dokument prüfen lassen, ohne es mit dem Büro zu teilen.',
    ],
    steps: [
      'Öffnen Sie außerhalb eines Projekts in der Seitenleiste [[nav.personalShelf]].',
      'Laden Sie über [[files.add.label]] Dateien hoch oder ziehen Sie sie auf die Seite.',
      'Aus einem Projekt holen Sie eine Kopie über das Menü der Datei mit [[files.actions.copyTo]].',
    ],
  },
  preview: {
    summary: 'Pläne und Dokumente ansehen, ohne sie herunterzuladen.',
    when: [
      'Sie wollen während eines Telefonats kurz in den Grundriss schauen.',
      'Sie blättern einen Ordner mit Fotos oder Plänen durch.',
      'Sie wollen wissen, was {productName} aus einem Gutachten herausgelesen hat.',
    ],
    steps: [
      'Klicken Sie in der Ablage auf eine Datei.',
      'Mit den Pfeilen oben wechseln Sie zur nächsten oder vorigen Datei.',
      '[[files.preview.view.details]] zeigt Zusammenfassung, Zuständige und Fassungen.',
    ],
    ask: 'Fass mir dieses Gutachten in wenigen Sätzen zusammen.',
  },
  ask_on_plan: {
    summary: 'Eine Stelle im Plan markieren und genau dazu fragen.',
    when: [
      'Sie verstehen ein Detail im Schnitt nicht und wollen es erklärt haben.',
      'Sie wollen wissen, ob ein Bereich im Grundriss zur Ausschreibung passt.',
      'Sie müssten die Stelle sonst lange mit Worten beschreiben.',
    ],
    steps: [
      'Öffnen Sie den Plan.',
      'Ziehen Sie mit der Maus einen Rahmen um die Stelle und wählen Sie [[files.preview.frame.ask]]. Am Tablet wählen Sie zuerst [[files.preview.drawingTools.ask]].',
      'Schreiben Sie Ihre Frage in den Chat und senden Sie sie ab.',
      'Stellen, auf die sich die Antwort bezieht, sind im Plan mit Buchstaben markiert.',
    ],
    ask: 'Was ist in diesem Ausschnitt dargestellt?',
  },
  annotations: {
    summary: 'Anmerkungen direkt am Plan festhalten und offene Punkte bis zur Erledigung verfolgen.',
    when: [
      'Beim Durchsehen eines Plans fällt Ihnen ein Fehler auf, den jemand beheben muss.',
      'Vor der Besprechung wollen Sie wissen, was im Projekt noch offen ist.',
      'Ein Fachplaner soll eine Stelle klären, und Sie wollen das nicht vergessen.',
    ],
    steps: [
      'Öffnen Sie den Plan und wählen Sie [[files.preview.drawingTools.annotate]].',
      'Klicken Sie auf die Stelle und schreiben Sie, was zu tun ist. Wen Sie mit „@“ nennen, der kann zuständig werden.',
      'Alle offenen Punkte des Projekts finden Sie in [[nav.sections.files]] unter [[files.rootSort.openPoints]] im Menü für weitere Aktionen.',
      'Ist ein Punkt behoben, wählen Sie [[files.openPoints.issue.resolve]].',
    ],
    ask: 'Setz im Grundriss Erdgeschoß eine Anmerkung, dass beim Technikraum die Türbreite fehlt.',
  },
  plan_rounds: {
    summary: 'Alle, die an einem Blatt arbeiten, zu einer gemeinsamen Durchsicht mit Frist einladen.',
    when: [
      'Der Ausführungsplan soll bis Freitag von Statik, Haustechnik und Bauleitung angesehen sein.',
      'Sie wollen auf einen Blick sehen, bei wem ein Punkt gerade liegt.',
      'Eine Korrektur ist eingearbeitet, und wer sie angemerkt hat, soll sie bestätigen.',
    ],
    steps: [
      'Öffnen Sie den Plan und wählen Sie im Menü für weitere Aktionen [[files.review.start.open]].',
      'Suchen Sie die Personen und legen Sie fest, wer prüft, zeichnet, Stellung nimmt oder mitliest.',
      'Geben Sie unter [[files.review.start.due]] an, bis wann, und wählen Sie [[files.review.start.submit]].',
      'Die Liste am Plan zeigt jeden offenen Punkt bei der Person, bei der er liegt.',
      'Sind alle Punkte erledigt, wählen Sie im selben Menü [[files.review.start.invite]] und dann [[files.review.start.closeRound]].',
    ],
    ask: 'Starte für den Grundriss Erdgeschoß einen Planlauf mit meinem Projektteam bis Freitag.',
  },
  review_guests: {
    summary: 'Jemanden außerhalb des Büros einen einzelnen Plan ansehen und Stellung nehmen lassen, ohne Konto.',
    when: [
      'Der Statiker arbeitet nicht in {productName}, soll aber direkt am Plan antworten.',
      'Eine Firma soll nur dieses eine Blatt sehen und sonst nichts vom Projekt.',
    ],
    steps: [
      'Öffnen Sie den Plan und dort den Planlauf.',
      'Geben Sie Name und Firma der Person ein und legen Sie fest, ob sie Stellung nimmt oder mitliest.',
      'Wählen Sie [[files.review.guestInvite.submit]] und dann [[files.review.guestInvite.copy]].',
      'Schicken Sie den Link selbst. Er öffnet nur dieses Blatt, und was nur fürs Büro ist, bleibt im Büro.',
    ],
  },
  decisions: {
    summary: 'Festhalten, was im Projekt entschieden wurde, von wem und warum.',
    when: [
      'Der Bauherr entscheidet sich am Telefon für ein anderes Fenster.',
      'Monate später fragt jemand, warum die Stiege verlegt wurde.',
      'Eine Frage ist noch offen und darf nicht untergehen.',
    ],
    steps: [
      'Öffnen Sie in [[nav.sections.files]] den Bereich [[decisions.title]].',
      'Wählen Sie [[decisions.record.start]] und schreiben Sie die Entscheidung in einem Satz.',
      'Geben Sie unter [[decisions.fields.decider]] an, wer entschieden hat, und speichern Sie mit [[decisions.record.save]].',
      'Werden Sie um Bestätigung gebeten, antworten Sie mit [[decisions.answer.yes]] oder [[decisions.answer.wrong]].',
    ],
    ask: 'Halte fest, dass sich der Bauherr für Holzfenster entschieden hat.',
  },
  review_meetings: {
    summary: 'Pläne in der Besprechung Punkt für Punkt durchgehen und daraus das Protokoll erstellen.',
    when: [
      'Beim Jour fixe gehen Sie die offenen Anmerkungen am Bildschirm durch.',
      'Nach der Besprechung soll das Protokoll noch am selben Tag bei allen sein.',
      'Jemand von außerhalb des Büros sitzt dabei und soll Internes nicht sehen.',
    ],
    steps: [
      'Öffnen Sie einen Plan, zu dem ein Planlauf läuft, und wählen Sie im Menü für weitere Aktionen [[files.review.foot.startMeeting]].',
      'Haken Sie an, wer da ist, und starten Sie.',
      'Mit [[reviewMeetings.bar.next]] gehen Sie die Liste durch.',
      'Wählen Sie [[reviewMeetings.bar.createMinutes]], prüfen Sie die Vorschau und den Verteiler und dann [[reviewMeetings.minutes.side.send]].',
    ],
  },
  measure: {
    summary: 'Strecken, Flächen und ganze Räume direkt im Plan messen.',
    when: [
      'Ein Maß fehlt im Plan, und Sie brauchen es jetzt.',
      'Sie wollen eine Öffnung oder einen Gang nachmessen, bevor Sie ihn freigeben.',
      'Sie zählen Türen, Stützen oder Stellplätze auf einem Blatt.',
    ],
    steps: [
      'Öffnen Sie den Plan in den Dateien Ihres Projekts.',
      'Wählen Sie [[files.preview.drawingTools.measure]] und klicken Sie die Punkte nacheinander an.',
      'Ein Doppelklick beendet die Strecke, ein Klick auf den ersten Punkt schließt die Fläche.',
      'Mit [[files.review.measure.asNote]] bleibt die Messung für alle im Projekt am Plan stehen.',
    ],
    ask: 'Wie groß ist die Küche im Grundriss Erdgeschoß?',
  },
  measure_scale: {
    summary: 'Einem Plan den richtigen Maßstab geben, damit jede Messung stimmt.',
    when: [
      'Der Plan ist ein Scan oder wurde beim Export verkleinert.',
      'Ein gemessenes Maß passt nicht zu dem, das angeschrieben ist.',
    ],
    steps: [
      'Öffnen Sie den Plan und wählen Sie [[files.preview.drawingTools.measure]].',
      'Öffnen Sie [[files.review.measure.checkScale]].',
      'Messen Sie eine Strecke, deren Länge Sie kennen, und tragen Sie das wirkliche Maß ein.',
      'Ab jetzt rechnen alle Messungen auf diesem Blatt mit diesem Maßstab.',
    ],
  },
  measure_rooms: {
    summary: 'Alle Räume eines Plans mit ihren Flächen als Liste bekommen.',
    when: [
      'Sie brauchen eine Raumliste, und es gibt nur das PDF.',
      'Sie wollen wissen, ob ein Raumstempel zur gezeichneten Fläche passt.',
      'Jemand fragt nach der Nutzfläche eines Geschoßes.',
    ],
    steps: [
      'Öffnen Sie den Plan und wählen Sie [[files.preview.drawingTools.measure]].',
      'Klicken Sie in einen Raum, um seine Fläche und seinen Umfang zu sehen.',
      '[[documentRooms.card.allRooms]] öffnet die Liste aller Räume auf dem Blatt.',
      '[[documentRooms.table.export]] lädt die Liste herunter.',
    ],
    ask: 'Lies alle Räume mit ihren Flächen aus diesem Plan und zeig sie mir als Liste.',
  },
  plan_drawings: {
    summary: 'Von Hand über einen Plan skizzieren, sichtbar für alle im Projekt.',
    when: [
      'Ein Strich über dem Plan sagt es schneller als ein Satz.',
      'Sie wollen eine Idee am Plan ausprobieren, ohne die Datei zu ändern.',
      'Sie wollen sehen, was auf den vorigen Index gezeichnet wurde.',
    ],
    steps: [
      'Öffnen Sie den Plan und wählen Sie [[files.preview.drawings.draw]].',
      'Zeichnen Sie und wählen Sie [[files.preview.drawings.done]].',
      'Sobald etwas gezeichnet ist, blendet der Schalter [[files.preview.drawings.label]] rechts oben am Plan es aus und ein.',
      'Der Pfeil daneben legt die Zeichnungen älterer Fassungen blass über den Plan.',
      'Unter ⋯ gibt es den Plan auch als PDF: [[files.preview.drawings.pdf]].',
    ],
    ask: 'Zeichne den Fluchtweg in diesen Grundriss ein.',
  },
  versions: {
    summary: 'Sehen, was sich zwischen zwei Planständen geändert hat, und eine Fassung freigeben.',
    when: [
      'Die Statik schickt einen neuen Index, und niemand sagt, was anders ist.',
      'Sie wollen sicher sein, dass auf der Baustelle der richtige Stand verwendet wird.',
      'Ein Entwurf soll erst gelten, wenn ihn jemand geprüft hat.',
    ],
    steps: [
      'Laden Sie den neuen Stand ins Projekt hoch.',
      'Fragt {productName}, ob es eine neuere Fassung ist, wählen Sie [[files.preview.revision.confirm]].',
      'Öffnen Sie die Datei und wählen Sie unter [[files.preview.view.details]] bei der früheren Fassung [[files.preview.revision.compare]].',
      'Einen Entwurf geben Sie dort mit [[files.lifecycle.actions.submit]] zur Prüfung.',
    ],
    ask: 'Vergleich den neuen Grundriss mit der vorigen Fassung und sag mir, was sich geändert hat.',
  },
  search: {
    summary: 'Pläne und Dokumente im ganzen Büro finden, nach Namen, Plannummer oder Inhalt.',
    when: [
      'Sie wissen, dass es das Detail gibt, aber nicht in welchem Projekt.',
      'Sie brauchen die Liste aller aktuellen Pläne eines Projekts.',
      'Sie suchen den Bescheid, in dem eine bestimmte Auflage steht.',
    ],
    steps: [
      'Öffnen Sie [[nav.sections.search]] und geben Sie ein, was Sie suchen.',
      'Grenzen Sie die Treffer mit [[search.filters.toggle]] ein, etwa nach Projekt oder Art.',
      '[[search.views.register]] zeigt die Treffer als Tabelle mit Index und Fassung.',
      'Eine Suche, die Sie oft brauchen, behalten Sie mit [[search.saved.save]].',
    ],
    ask: 'Such mir alle Schnitte durch das Stiegenhaus.',
  },
  filing: {
    summary: 'Neue Dateien in die passenden Ordner einsortieren, nach Vorschlag und mit Ihrem Ja.',
    when: [
      'Nach dem Hochladen liegen viele Pläne lose in der obersten Ebene.',
      'Sie übernehmen ein Projekt, in dem lange niemand aufgeräumt hat.',
    ],
    steps: [
      'Legen Sie in der Ablage zuerst die Ordner an, die Sie haben wollen.',
      'Laden Sie Dateien hoch, und {productName} schlägt bei passenden einen Ordner vor.',
      'Mit [[files.filing.move]] nehmen Sie den Vorschlag an, mit [[files.filing.keep]] bleibt die Datei, wo sie ist.',
      'Für alle Dateien auf einmal wählen Sie im Menü für weitere Aktionen [[files.rootSort.menuItem]].',
    ],
    ask: 'Sortier die losen Dateien in diesem Projekt in die passenden Ordner ein.',
  },
  bin: {
    summary: 'Gelöschte Dateien und Ordner zurückholen.',
    when: [
      'Jemand hat versehentlich einen Ordner mit Plänen gelöscht.',
      'Sie brauchen ein Dokument, das Sie selbst vor Kurzem entfernt haben.',
    ],
    steps: [
      'Öffnen Sie in der Ablage [[files.workspace.openBin]].',
      'Jeder Eintrag zeigt, wer ihn gelöscht hat und bis wann er bleibt.',
      'Wählen Sie [[files.bin.restore]]. Das kann, wer den Ordner bearbeiten durfte.',
    ],
  },
  download: {
    summary: 'Dateien, ganze Ordner oder eine Auswahl auf den eigenen Rechner laden.',
    when: [
      'Die Baufirma braucht die aktuellen Pläne gesammelt.',
      'Sie wollen eine Tabelle in Ihrem eigenen Programm weiterbearbeiten.',
      'Jemand braucht eine frühere Fassung eines Plans.',
    ],
    steps: [
      'Wählen Sie im Menü einer Datei [[files.actions.download]].',
      'Für Word- und ähnliche Dateien gibt es dort auch [[files.actions.downloadPdf]].',
      'Mit [[files.actions.print]] geht ein Plan direkt zum Drucker, bei geöffneter Datei auch mit Strg+P.',
      'Mehrere Dateien markieren Sie und wählen [[files.zipDownload.action]].',
    ],
  },
  agent_authored: {
    summary: 'Briefe, Tabellen und Berichte im Chat als fertigen Entwurf bekommen und im Projekt ablegen.',
    when: [
      'Sie brauchen ein Schreiben an die Behörde und wollen nicht bei null beginnen.',
      'Aus den Angaben im Projekt soll eine Tabelle für den Bauherrn werden.',
      'Ein Bericht zur Baubegehung soll heute noch hinaus.',
    ],
    steps: [
      'Sagen Sie im Chat Ihres Projekts, welches Dokument Sie brauchen.',
      'Sehen Sie den Entwurf in Ruhe durch und sagen Sie im Chat, was sich ändern soll.',
      'Passt er, wählen Sie [[chat.cards.documentDraft.file]] oder [[chat.cards.fileDraft.download]].',
    ],
    ask: 'Schreib mir einen Entwurf für das Begleitschreiben zur Einreichung als Word-Dokument.',
  },
}
