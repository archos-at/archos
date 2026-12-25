# QaExcerpt

Eine Frage aus dem Büro und die Antwort, wie sie im Workspace steht, mit ihren Quellen. Komponente `apps/website/src/components/blocks/QaExcerpt.astro`, Vertrag `QaExcerptBlock` in `contracts.ts`, Styles `ui-sheet` und `ui-qa` in `css/blocks.css`.

**Props:** `question`, `answer` (Markdown: Absätze, fett, Listen; rohes HTML wird maskiert), `sources` (0–6, je `kind`, `title`, `detail`), `sourceCount`, `asker`, `caption`, `locale`.

- Drei Zeilen im Schriftfeld (`ui-sheet`): Frage, Antwort, Quellen. Die Frage in `heading-3`, die Antwort in `body`, je Quelle eine Zeile mit ihrer Art am Ende. Keine nachgebaute Oberfläche, keine Knöpfe, die man nicht drücken kann.
- `asker` ist eine Rolle („Projektleiterin, Wohnbau in Wien“), nie ein Name.
- Die Arten sind die Quellenarten des Produkts; `contracts.test.ts` prüft die Kopie der Website gegen die generierte Liste des Workspace. Beschriftung aus `ui.ts` (`sourceKinds`), ausgeschrieben statt getönt.
- „Abgeleitet aus 7 Quellen“ nur, wenn `sourceCount` gesetzt ist; die Zahl ist mindestens die der gezeigten Quellen.
- Nur echte Antworten, gekürzt höchstens durch Weglassen.
