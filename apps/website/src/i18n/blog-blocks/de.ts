import type { BlogBlocksCopy } from './copy';

export const de: BlogBlocksCopy = {
  title: 'Bausteine für Blogbeiträge',
  description: 'Die Bausteine, die in einen Beitrag gesetzt werden können, mit Beispielinhalt. Nicht verlinkt, nicht indexiert.',
  kicker: 'Intern',
  heading: 'Bausteine für Blogbeiträge.',
  lead: 'Jeder Baustein, den die Redaktion in einen Beitrag setzen kann, mit Beispielinhalt aus einem Architekturbüro. Alle Zahlen auf dieser Seite sind Beispielwerte.',
  blocks: {
    keyTakeaways: {
      name: 'Das Wichtigste in Kürze',
      note: 'Steht am Anfang eines Beitrags, drei bis fünf Sätze, die man mitnimmt.',
      examples: [
        {
          items: [
            'Rev. D ändert drei Dinge im Inneren des Moduls: Arbeitsplatz, Einbauschrank und Installationswand.',
            'Tragwerk, Fassade und Modultrennwände sind gleich geblieben.',
            'Jede Änderung geht auf ein Protokoll, eine Mail oder das Raumprogramm zurück.',
          ],
        },
      ],
    },
    keyFigures: {
      name: 'Kennzahlen',
      note: 'Zwei bis vier Werte in einer Reihe. Jeder Wert nennt seine Quelle.',
      examples: [
        {
          items: [
            { value: '3', label: 'Änderungen im Inneren', source: 'Planvergleich Rev. C mit Rev. D, Modul 1:25' },
            { value: '0', label: 'Änderungen an Tragwerk und Fassade', source: 'Planvergleich Rev. C mit Rev. D, Modul 1:25' },
            { value: '10', label: 'Protokolle und Mails gelesen', source: 'Projektablage, Stand 25.09.' },
          ],
        },
      ],
    },
    image: {
      name: 'Bild',
      note: 'Ein Bild oder eine Zeichnung über die Lesespalte hinaus, die Bildunterschrift darunter.',
      examples: [
        {
          image: 'revision-d',
          alt: 'Grundriss eines Wohnmoduls mit Küchenzeile, Bad und Eingang.',
          caption: 'Wohnmodul im Grundriss, Rev. D vom 25.09.',
        },
      ],
    },
    screenshot: {
      name: 'Screenshot aus dem Produkt',
      note: 'Wie ein Bild, mit einem Titel vor der Bildunterschrift.',
      examples: [
        {
          image: 'model-check',
          alt: 'Prüfbericht zu einem Gebäudemodell mit einer Liste der gefundenen Abweichungen.',
          title: 'Prüfung am Modell',
          caption: 'Jede Abweichung nennt das Bauteil und die Regel dazu.',
        },
      ],
    },
    gallery: {
      name: 'Galerie',
      note: 'Mehrere Bilder zum Blättern, mit der Maus, dem Finger oder den Pfeiltasten.',
      examples: [
        {
          label: 'Zwei Planstände eines Wohnmoduls',
          items: [
            { title: 'Rev. C, 12.09.', text: 'Die Küchenzeile steht in der Mitte der oberen Wand.', image: 'revision-c', alt: 'Grundriss eines Wohnmoduls, Rev. C: Küchenzeile in der Mitte der oberen Wand, Bad rechts oben, Eingang rechts.' },
            { title: 'Rev. D, 25.09.', text: 'Die Küchenzeile läuft über die ganze Breite.', image: 'revision-d', alt: 'Derselbe Grundriss in Rev. D: Küchenzeile über die ganze Breite mit Schreibplatz, Einbauschrank am Eingang, Vorsatzschale am Bad.' },
          ],
        },
      ],
    },
    compare: {
      name: 'Vorher und nachher',
      note: 'Zwei Planstände derselben Zeichnung. Die Trennlinie lässt sich mit der Maus, dem Finger und den Pfeiltasten verschieben.',
      examples: [
        {
          before: 'revision-c',
          beforeAlt: 'Grundriss eines Wohnmoduls, Rev. C: Küchenzeile in der Mitte der oberen Wand, Bad rechts oben, Eingang rechts.',
          beforeLabel: 'Rev. C, 12.09.',
          after: 'revision-d',
          afterAlt: 'Derselbe Grundriss in Rev. D: Küchenzeile über die ganze Breite mit Schreibplatz, Einbauschrank am Eingang, Vorsatzschale am Bad.',
          afterLabel: 'Rev. D, 25.09.',
          caption: 'Wohnmodul im Grundriss, Rev. C vom 12.09. und Rev. D vom 25.09.',
        },
      ],
    },
    annotatedImage: {
      name: 'Bild mit Markierungen',
      note: 'Nummern auf einer Zeichnung und dieselben Nummern darunter mit ihrer Notiz.',
      examples: [
        {
          image: 'revision-d',
          imageAlt: 'Grundriss eines Wohnmoduls in Rev. D mit drei nummerierten Markierungen.',
          markers: [
            {
              x: 22.5,
              y: 26,
              title: 'Arbeitsplatz in die Küchenzeile integriert',
              text: 'Die Küchenzeile läuft jetzt über die ganze Modulbreite, links mit Schreibplatz. Wunsch der Bauherrschaft nach einem Arbeitsplatz je Einheit, Protokoll Nr. 12.',
            },
            { x: 80.3, y: 74, title: 'Einbauschrank am Eingang ergänzt', text: 'Mehr Stauraum, wie im Raumprogramm je Einheit gefordert, S. 6.' },
            {
              x: 65,
              y: 40,
              title: 'Installationswand am Bad ergänzt',
              text: 'Die Leitungen laufen gebündelt in der neuen Vorsatzschale und nicht mehr durch die Modultrennwand. TGA-Abstimmung vom 25.09.',
            },
          ],
          caption: 'Was sich in Rev. D geändert hat, mit dem Beleg für jede Änderung.',
        },
      ],
    },
    chart: {
      name: 'Diagramme',
      note: 'Balken, gruppiert oder gestapelt, und Linien. Die Werte tippt die Redaktion als kleine Tabelle, gezeichnet wird auf dem Server.',
      examples: [
        {
          form: 'bar',
          title: 'Mit jedem Planstand ändern sich weniger Räume.',
          caption: 'Geänderte Räume je Planstand, Wohnbau mit 24 Einheiten.',
          labels: ['Rev. A', 'Rev. B', 'Rev. C', 'Rev. D', 'Rev. E'],
          series: [{ name: 'Geänderte Räume', values: [14, 9, 6, 3, 1] }],
          source: 'Beispielwerte',
        },
        {
          form: 'bar',
          title: 'In der Ausführung entstehen die meisten Planstände.',
          caption: 'Planstände je Leistungsphase in zwei Projekten.',
          labels: ['Vorentwurf', 'Entwurf', 'Einreichung', 'Ausführung'],
          series: [
            { name: 'Wohnbau Seestadt', values: [4, 6, 3, 11] },
            { name: 'Schule Floridsdorf', values: [3, 5, 4, 9] },
          ],
          source: 'Beispielwerte',
        },
        {
          form: 'bar',
          stacking: 'stacked',
          title: 'Die meisten Rückfragen betreffen den Brandschutz.',
          caption: 'Rückfragen der Behörde je Monat, nach Thema.',
          labels: ['Jän.', 'Feb.', 'März', 'Apr.', 'Mai', 'Juni'],
          series: [
            { name: 'Brandschutz', values: [5, 7, 4, 6, 8, 5] },
            { name: 'Barrierefreiheit', values: [2, 3, 2, 4, 2, 3] },
            { name: 'Stellplätze', values: [1, 1, 2, 1, 0, 2] },
          ],
          source: 'Beispielwerte',
        },
        {
          form: 'line',
          title: 'Bis zur Einreichung sinkt die Zahl offener Rückfragen.',
          caption: 'Offene und neue Rückfragen im Projekt je Kalenderwoche.',
          axisLabel: 'Rückfragen',
          labels: ['KW 30', 'KW 31', 'KW 32', 'KW 33', 'KW 34', 'KW 35', 'KW 36', 'KW 37', 'KW 38', 'KW 39', 'KW 40', 'KW 41'],
          series: [
            { name: 'Offen', values: [18, 21, 24, 22, 19, 17, 15, 12, 10, 7, 5, 3] },
            { name: 'Neu', values: [6, 7, 5, 3, 2, 3, 2, 1, 2, 1, 1, 0] },
          ],
          source: 'Beispielwerte',
        },
      ],
    },
    legalSource: {
      name: 'Rechtsquelle',
      note: 'Eine Norm oder ein Gesetz, auf das sich der Beitrag stützt: Fundstelle, Fassung, Wortlaut und der Weg zur Quelle.',
      examples: [
        {
          title: 'OIB-Richtlinie 3',
          section: 'Punkt 11.2.1',
          version: 'Ausgabe Mai 2023',
          issuer: 'Österreichisches Institut für Bautechnik',
          excerpt: 'Die lichte Raumhöhe von Aufenthaltsräumen muss mindestens 2,50 m betragen.',
          excerptLang: 'de',
          url: 'https://www.oib.or.at/',
        },
      ],
    },
    qaExcerpt: {
      name: 'Frage und Antwort',
      note: 'Eine Frage aus dem Büro und die Antwort, wie sie im Workspace steht, mit ihren Quellen.',
      examples: [
        {
          question: 'Ist der Aufgang als Fluchtweg breit genug?',
          asker: 'Projektleiterin, Wohnbau in Wien',
          answer:
            '**Ja, bis auf eine Stelle.** Das Brandschutzkonzept setzt für den Aufgang eine lichte Breite von mindestens 1,20 m an. Im Grundriss 1:100 ist er mit 1,30 m eingetragen, der Handlauf ist dabei schon abgezogen.\n\nAm Podest im 2. OG steht ein Schacht, der die Breite auf 1,15 m verringert. Das sollte mit der Haustechnik geklärt werden, bevor der Plan zur Einreichung geht.',
          sources: [
            { kind: 'project', title: 'Grundrisse 1:100', detail: 'Rev. D' },
            { kind: 'project', title: 'Brandschutzkonzept', detail: 'Punkt 4.2' },
            { kind: 'building_law', title: 'OIB-Richtlinie 2', detail: 'Punkt 5' },
            { kind: 'office', title: 'Checkliste Fluchtwege' },
          ],
          sourceCount: 7,
        },
      ],
    },
    quote: {
      name: 'Zitat',
      note: 'Ein Satz einer Person, darunter wer ihn gesagt hat.',
      examples: [
        {
          quote: 'Hier steht ein Satz, den jemand wirklich gesagt hat und so freigegeben hat.',
          name: 'Vorname Nachname',
          role: 'Projektleitung',
          office: 'Beispielbüro',
        },
      ],
    },
    callout: {
      name: 'Hinweis',
      note: 'Eine Anmerkung neben dem Text. Die wichtige Fassung hebt sich stärker ab.',
      examples: [
        {
          tone: 'note',
          title: 'Stand der Unterlagen',
          text: 'Die Planstände in diesem Beitrag sind vom 25.09. Spätere Änderungen sind nicht berücksichtigt.',
        },
        {
          tone: 'important',
          title: 'Vor der Einreichung prüfen',
          text: 'Die Breite am Podest liegt unter dem Maß im Brandschutzkonzept.',
        },
      ],
    },
    code: {
      name: 'Code',
      note: 'Befehle, Ausschnitte aus Dateien, Formate.',
      examples: [
        {
          language: 'text',
          code: "#88= IFCWALL('2O2Fr$t4X7Zf8NOew3FLKr',#5,'EG IW Wohnen/Büro',$,$,#71,#86,$,.PARTITIONING.);\n#91= IFCRELVOIDSELEMENT('1YvctVUKr0kugbFTf53O9L',#5,$,$,#88,#90);",
        },
      ],
    },
    cta: {
      name: 'Aufforderung',
      note: 'Ein nächster Schritt am Ende eines Beitrags, mit einem oder zwei Zielen auf der Website.',
      examples: [
        {
          title: 'Mit einem Ihrer Projekte ansehen?',
          text: 'Wir zeigen Ihnen eine echte Frage aus Ihrem Büro.',
          primary: 'demo',
          secondary: 'contact',
        },
      ],
    },
    customFigure: {
      name: 'Eigene Figur',
      note: 'Eine Figur, die für einen Beitrag gebaut wurde. Die Redaktion wählt sie aus einer Liste, gebaut und geprüft wird sie im Code.',
      examples: [
        {
          figure: 'three-houses-plan',
          caption: 'Ein Grundriss zum Umschalten. Alle drei Häuser stammen aus demselben Auftrag.',
        },
      ],
    },
    isoStackFigure: {
      name: 'Stapel',
      note: 'Die Schichten eines Systems von oben nach unten, mit dem, was von der Seite dazukommt.',
      examples: [
        {
          title: 'Der Weg zur Antwort',
          alt: 'Explosionszeichnung mit sechs Schichten: Quellen, Aufbereitung, Index, Suche, Prüfung, Antwort',
          caption: 'Jede Antwort von {name} fällt durch diesen Stapel. Jede Schicht verlässt sich nur auf das, was die Schicht darüber schon bereinigt hat.',
          layers: [
            { label: 'Quellen', sublabel: 'Baurecht, Büro, Projekt, Web', glyph: 'tiles' },
            { label: 'Aufbereitung', sublabel: 'Text, Tabellen, Zeichnungen', glyph: 'funnel' },
            { label: 'Index', sublabel: 'Vektoren und Volltext in einem Speicher', glyph: 'disc', accent: true },
            { label: 'Suche', sublabel: 'Zwei Kanäle, parallel', glyph: 'lines' },
            { label: 'Prüfung', sublabel: 'Zitate gegen den Quelltext', glyph: 'check' },
            { label: 'Antwort', sublabel: 'Belegt bis auf die Seite', glyph: 'doc' },
          ],
          satellites: [
            { layer: 5, label: 'Projektgedächtnis', sub: 'Notizen, pro Frage abgerufen' },
            { layer: 5, label: 'Lektionen', sub: 'Aus Meldungen, plattformweit' },
          ],
        },
      ],
    },
    scopeFigure: {
      name: 'Ebenen',
      note: 'Bereiche, die ineinander liegen, und wer sie sieht.',
      examples: [
        {
          title: 'Vier Ebenen, ineinander',
          alt: 'Vier ineinander geschachtelte Rahmen: Plattform mit geteiltem Baurecht, Büro-Archiv, Projektdokumente, Gespräch. Ein Pfeil zeigt, wie eine Frage von innen nach außen sucht.',
          caption: 'Eine Frage sucht von dort nach außen, wo sie gestellt wird: ihr Gespräch, ihr Projekt, ihr Büro, das geteilte Baurecht. Nie von außen nach innen, und nie seitwärts in ein anderes Büro.',
          levels: [
            { label: 'Plattform', holds: 'Baurecht, geteilte Lektionen', visible: 'Alle' },
            { label: 'Büro', holds: 'Ihr Archiv, Ihre Standards', visible: 'Ihr Büro' },
            { label: 'Projekt', holds: 'Raumprogramme, Bescheide, Zeichnungen', visible: 'Projektmitglieder' },
            { label: 'Gespräch', holds: 'Was Sie gerade anhängen', visible: 'Dieser Chat' },
          ],
          search: 'Eine Frage sucht nach außen',
        },
      ],
    },
    hybridFigure: {
      name: 'Zwei Wege',
      note: 'Eine Frage, zwei Suchwege, eine gemeinsame Liste.',
      examples: [
        {
          title: 'Zwei Kanäle, eine Kandidatenliste',
          alt: 'Eine Frage verzweigt in einen semantischen und einen wörtlichen Kanal, zusammengeführt in eine Kandidatenliste mit Deckel pro Dokument',
          caption: 'Jeder Kanal deckt den blinden Fleck des anderen: Embeddings finden Umschreibungen, exakte Suche findet Punktnummern. Der Deckel verhindert, dass eine Richtlinie mit 200 Seiten den zweiseitigen Erlass verdrängt.',
          labels: {
            query: 'Frage',
            querySub: '„Fluchtwegbreite, Kindergarten?“',
            semantic: 'Semantischer Kanal',
            semanticSub: 'Findet Umschreibungen',
            lexical: 'Wörtlicher Kanal',
            lexicalSub: 'Findet „OIB-4 Punkt 2.1.1“',
            merge: 'Kandidaten vereint',
            mergeSub: 'Beide Kanäle zählen',
            cap: 'Deckel pro Dokument',
            capSub: 'Kein PDF verdrängt den Rest',
          },
        },
      ],
    },
    lessonLoopFigure: {
      name: 'Schleife',
      note: 'Sechs Schritte und der Weg zurück zum ersten.',
      examples: [
        {
          title: 'Die Lernschleife',
          alt: 'Sechs Stationen im Kreis: Meldung, Anonymisierung, Destillation, Audit, Deduplizierung, aktive Lektion, die zurück in jede Antwort fließt',
          caption: 'Eine Meldung durchläuft die Schleife ohne weiteres Zutun. Die Kontrollgruppe läuft absichtlich außerhalb: ein kleiner Teil der Gespräche bekommt keine Lektionen, damit messbar bleibt, ob sie wirken.',
          labels: {
            steps: [
              { label: 'Meldung', sub: 'Kategorie und ein Satz' },
              { label: 'Anonymisierung', sub: 'Namen und Projekte raus' },
              { label: 'Destillation', sub: 'Der Fehler hinter dem Fall' },
              { label: 'Audit', sub: 'Zweites Modell, unabhängig' },
              { label: 'Deduplizierung', sub: '50 Meldungen, eine Lektion' },
              { label: 'Lektion aktiv', sub: 'Plattformweit' },
            ],
            loop: 'Jede Antwort trägt sie',
            holdout: 'Kontrollgruppe',
            holdoutSub: 'Gespräche ohne Lektionen',
          },
        },
      ],
    },
  },
};
