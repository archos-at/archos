# KeyFigures

Zwei bis vier Kennzahlen in einer Reihe: der Wert groß, darunter, was er zählt, darunter seine Quelle. Komponente `apps/website/src/components/blocks/KeyFigures.astro`, Vertrag `KeyFiguresBlock` in `contracts.ts`, Styles `ui-figures` in `css/blocks.css`.

**Props:** `items` (2–4, je `value`, `unit`, `label`, `source`), `locale`.

- Über jedem Wert eine Haarlinie in `--ink`, kein Kasten, keine Fläche. Wert in `display-xl`, schmal in `heading-1`; Beschriftung `body` in `ink`, Quelle `small` in `ink-muted`.
- Ab 720px Breite des Blocks eine Spalte je Wert, darunter zwei.
- `value` ist Text, so wie er gelesen wird („3,5“, „1.284“), und enthält eine Ziffer.
- Jede Zahl hat eine Quelle. Teilen sich alle Werte dieselbe, steht sie einmal unter der Reihe.
- Zahlen zählen nicht hoch.
