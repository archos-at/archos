# PostFigure

Ein Bild, ein Screenshot oder eine Zeichnung in einem Beitrag, darunter Titel und Bildunterschrift. Komponente `apps/website/src/components/figures/PostFigure.astro`, Styles `ui-figure` und `ui-block-caption` in `css/blocks.css`.

**Props:** `title` (in `ink`, vor der Unterschrift), `caption`, `wide` (Standard an), `alt` (was eine Zeichnung zeigt; ein Bild bringt seinen Alternativtext selbst mit).

- Steht auf dem Grund der Seite, ohne Rahmen und ohne Fläche.
- Reicht beidseitig über die Lesespalte hinaus, bis 1040px, wie das Titelbild. `wide={false}` für eine Zeichnung, die nicht mehr Platz braucht als Text.
- Zeichnungen (`IsoStackFigure`, `ScopeFigure`, `HybridFigure`, `LessonLoopFigure`) richten sich nach der Breite der Figur, nicht des Fensters: schmal laufen sie von oben nach unten, mit derselben Schriftgröße.
- Linien 1px in `--ink`, höchstens ein gefülltes Element: das, worum es geht.
