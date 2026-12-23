# CustomFigure

Eine Figur, die für einen einzelnen Beitrag gebaut wurde und die kein anderer Baustein kann. Im CMS der Baustein „Custom figure“: Die Redaktion wählt sie aus einer Liste und schreibt die Unterschrift. Komponente `apps/website/src/components/figures/CustomFigure.astro`, Liste `CUSTOM_FIGURE_IDS` in `apps/website/src/lib/custom-figures.ts`.

**Props:** `figure` (Id aus der Liste), `caption`, `locale`.

Eine neue Figur:

1. Komponente in `apps/website/src/components/figures/`, Text in beiden Sprachen in `apps/website/src/i18n/figures/`.
2. Id in `CUSTOM_FIGURE_IDS` und in `CUSTOM_FIGURES` von `apps/cms/src/fields/choices.ts`, mit einem lesbaren Namen in `LABELS`. `cms-choices.test.ts` hält die beiden Listen gleich.
3. In `CustomFigure.astro` eintragen.

- Jede Figur funktioniert ohne Script, mit Tastatur und ab 320px Breite.
- Zahlen kommen aus Daten im Repository und haben einen Test, nie aus dem Text.
- Erst prüfen, ob ein vorhandener Baustein reicht.
