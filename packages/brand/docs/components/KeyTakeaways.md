# KeyTakeaways

„Das Wichtigste in Kürze“ / „Key takeaways“: drei bis fünf Sätze, die man aus dem Beitrag mitnimmt, an seinem Anfang. Komponente `apps/website/src/components/blocks/KeyTakeaways.astro`, Vertrag `KeyTakeawaysBlock` in `contracts.ts`, Styles `ui-sheet` und `ui-takeaways` in `css/blocks.css`.

**Props:** `items` (3–5 Sätze), `title` (ersetzt die Standardüberschrift), `level` (2 oder 3, Standard 2), `locale`.

- Gesetzt wie ein Schriftfeld (`ui-sheet`): die Überschrift links in `heading-3`, die Sätze rechts in `body`, getrennt durch Haarlinien in `--line`, ohne Aufzählungszeichen.
- Ein `<aside>` mit eigener Überschrift, damit Screenreader ihn in der Überschriftenliste finden.
- Ganze Sätze mit Punkt, je höchstens 200 Zeichen. Jeder Satz ist im Beitrag belegt; keine Teaser, keine Fragen.
- Einmal je Beitrag, unter dem Titelbild.
