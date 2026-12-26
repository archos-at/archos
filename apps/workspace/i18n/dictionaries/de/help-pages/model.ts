import type { en } from '../../en'

export const model: typeof en.helpPages.features.model = {
  viewer: {
    summary: 'Das Gebäudemodell direkt im Browser ansehen, aufschneiden, begehen und messen.',
    when: [
      'Die Fachplanung schickt ein neues Modell, und Sie wollen es ansehen, ohne Ihr CAD zu starten.',
      'In der Besprechung zeigen Sie dem Bauherrn, wie die Stiege im Haus liegt.',
      'Sie brauchen rasch ein Maß, das in keinem Plan steht.',
    ],
    steps: [
      'Öffnen Sie in der [[nav.sections.files]] die IFC-Datei Ihres Projekts.',
      'Drehen Sie das Modell mit der Maus und klicken Sie ein Bauteil an, um es zu wählen.',
      'Mit [[bim.view.section]] schneiden Sie das Haus auf, mit [[bim.view.walk]] gehen Sie in Augenhöhe durch die Räume.',
      'Mit [[bim.view.measure]] klicken Sie Punkte an und lesen Strecken und Flächen ab.',
    ],
  },
  tables: {
    summary: 'Ein Raumbuch mit Flächen und Rauminhalten je Geschoß aus dem Modell ziehen.',
    when: [
      'Der Bauherr will die aktuellen Nutzflächen, und das Modell ist neuer als jede Liste.',
      'Sie vergleichen nach einer Umplanung, wie groß die Räume jetzt sind.',
      'Für die Kostenschätzung brauchen Sie die Flächen in Ihrer Tabellenkalkulation.',
    ],
    steps: [
      'Öffnen Sie das Modell und dort [[files.preview.view.details]].',
      'Wählen Sie [[bim.details.tables]].',
      'Sehen Sie im [[bim.schedule.title]] die Räume nach Geschoßen und klicken Sie einen an, um ihn im Modell zu finden.',
      'Mit [[bim.schedule.download]] laden Sie das Raumbuch herunter.',
    ],
    ask: 'Gib mir aus diesem Modell alle Räume mit Nettofläche je Geschoß.',
  },
  check: {
    summary: 'Sehen, was im Modell passt, was fehlt und was Sie schon geklärt haben.',
    when: [
      'Bevor das Modell an die Fachplanung geht, wollen Sie wissen, welche Angaben noch fehlen.',
      'Vor der Einreichung gehen Sie Türen, Stiegen und Raumhöhen der Reihe nach durch.',
      'Sie haben etwas anhand der Zeichnung geklärt und wollen das beim Modell festhalten.',
    ],
    steps: [
      'Öffnen Sie das Modell, dann [[files.preview.view.details]] und [[bim.details.check]].',
      'Klappen Sie eine Anforderung auf, um die gemessenen Werte und die Bauteile im Modell zu sehen.',
      'Was Sie selbst geklärt haben, halten Sie mit [[bim.compliance.confirmed.confirm]] fest, wenn Sie im Projekt bearbeiten dürfen.',
      'Fehlende Angaben geben Sie mit [[bim.compliance.export.short]] an Ihr CAD weiter.',
    ],
    ask: 'Prüf in diesem Modell, ob bei allen Türen und Stiegen die nötigen Angaben stehen, und zeig mir die Lücken.',
  },
  marks: {
    summary: 'Anmerkungen direkt am Modell setzen, mit Blickwinkel, Schnitt und Auswahl, und sie mit anderen Programmen austauschen.',
    when: [
      'Bei der Durchsicht fällt Ihnen ein Durchbruch auf, den jemand im Team prüfen soll.',
      'Die Haustechnik schickt ihre Kollisionen als BCF-Datei.',
      'Sie wollen offene Punkte am Modell in Ihr CAD übernehmen.',
    ],
    steps: [
      'Öffnen Sie das Modell und drehen Sie es auf die Stelle, um die es geht.',
      'Wählen Sie [[bim.view.annotate]], schreiben Sie Ihre Anmerkung und speichern Sie sie mit der Eingabetaste.',
      'Öffnen Sie eine Anmerkung und wählen Sie [[bim.marks.jump]], um die gespeicherte Ansicht wiederzusehen.',
      'Zum Austausch öffnen Sie [[files.preview.view.details]] und bei [[bim.details.bcf]] das Menü [[bim.marks.bcf.menu]].',
    ],
    ask: 'Zeig mir alle offenen Anmerkungen an diesem Modell.',
  },
  in_chat: {
    summary: 'Fragen zum Gebäudemodell in Ihren Worten stellen und Antworten mit den passenden Bauteilen bekommen.',
    when: [
      'Jemand fragt am Telefon, wie viele Türen es im zweiten Obergeschoß gibt.',
      'Sie wollen wissen, welche Außenwände ein bestimmter Aufbau betrifft.',
      'Vor der Ausschreibung brauchen Sie Mengen, ohne selbst zu zählen.',
    ],
    steps: [
      'Öffnen Sie den Chat des Projekts, in dem das Modell liegt.',
      'Stellen Sie Ihre Frage in ganzen Sätzen und nennen Sie Bauteil und Geschoß.',
      'Geht es um ein bestimmtes Bauteil, klicken Sie es im Modell an und wählen [[bim.view.ask]].',
    ],
    ask: 'Wie viele Türen hat das Modell im 2. Obergeschoß, und wie breit sind sie?',
  },
  cad: {
    summary: 'Mit Archicad verbinden und am offenen Modell fragen, prüfen und Änderungen vorschlagen lassen, die erst mit Ihrer Bestätigung geschehen.',
    when: [
      'Sie müssen bei vielen Bauteilen dieselbe Angabe nachtragen.',
      'Sie wollen wissen, was im offenen Modell noch fehlt, ohne Listen anzulegen.',
      'Eine Umplanung betrifft mehrere Wände, und Sie wollen die Änderung vorher sehen.',
    ],
    steps: [
      'Öffnen Sie im Benutzermenü den Eintrag für {productName} in Archicad und laden Sie die Datei für Ihren Rechner.',
      'Öffnen Sie die Datei, installieren Sie sie und starten Sie Archicad mit einem Projekt.',
      'Melden Sie sich in {productName} in Archicad an, wählen Sie [[cad.connect.insideAction]] und ordnen Sie das Modell einem Projekt zu.',
      'Schreiben Sie, was geändert werden soll, und prüfen Sie die Vorschau, bevor Sie sie übernehmen.',
      'Gefällt Ihnen das Ergebnis nicht, wählen Sie [[cad.change.takeBack]].',
    ],
    ask: 'Trag bei allen Innentüren im offenen Archicad-Modell die Feuerwiderstandsklasse ein, die in der Türliste steht.',
  },
}
