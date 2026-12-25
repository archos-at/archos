# Compare

Vorher/nachher: zwei Stände derselben Zeichnung übereinander, mit einer Trennlinie, die die Leserin verschiebt. Komponente `apps/website/src/components/blocks/Compare.astro`, Vertrag `CompareBlock` in `contracts.ts`, Styles `ui-compare` in `css/blocks.css`.

**Props:** `before`, `after` (Bilder mit `src`, `width`, `height`, `alt`, optional `srcset`, `sizes`; gleiches Seitenverhältnis), `beforeLabel`, `afterLabel` (Namen der Stände: „Rev. C, 12.09.“), `caption`, `start` (Startposition in Prozent, Standard 50), `locale`.

- Ohne Script stehen beide Stände untereinander, jeder mit seinem Namen darüber. Nichts fehlt.
- Mit Script liegen sie übereinander: links der frühere, rechts der spätere Stand, getrennt durch eine 2px-Linie in `--ink` mit einem 44px-Griff.
- Die Namen stehen über der Zeichnung, nie auf ihr. Ein Klick auf einen Namen zeigt seinen Stand ganz.
- Bedienung über ein natives `<input type="range">` über der ganzen Zeichnung: Pfeiltasten, Pos1/Ende, Bild auf/ab, Screenreader. Ziehen mit Maus oder Finger nimmt die Linie mit; senkrecht scrollt die Seite weiter (`touch-action: pan-y`). Der Fokus steht am Griff.
- Die Linie folgt der Hand oder der Taste sofort, ohne Übergang.
- Für zwei Stände desselben Ausschnitts. Zwei verschiedene Bilder nebeneinander sind kein Vergleich.
