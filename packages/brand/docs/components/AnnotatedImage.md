# AnnotatedImage

Ein Bild (Zeichnung, Screenshot) mit nummerierten Markierungen und denselben Nummern als Notizen darunter. Komponente `apps/website/src/components/blocks/AnnotatedImage.astro`, Vertrag `AnnotatedImageBlock` in `contracts.ts`, Styles `ui-annotated` in `css/blocks.css`.

**Props:** `image` (`src`, `width`, `height`, `alt`, optional `srcset`, `sizes`), `markers` (1–9, je `x`, `y` in Prozent von links oben, `title`, `text`), `caption`, `locale`.

- Markierungen wie die Achskreise einer Zeichnung: 32px Kreis in `--ink`, Ziffer in `--on-ink`, 2px Ring in `--surface`, damit sie auf dunklen Linien lesbar bleiben. In den Notizen derselbe Kreis als Umriss.
- Die Notizen stehen in Spalten über die Breite der Zeichnung, schmal untereinander: Titel `body`, Text `small` in `ink-muted`. Nichts steht nur im Hover.
- Markierung und Notiz gehören zusammen: Klick, Fokus und Hover kehren beide Kreise um. Ein Klick scrollt den Partner nur dann ins Bild, wenn er nicht sichtbar ist.
- Ohne Script ist jede Markierung ein Link zu ihrer Notiz und zurück; `:target` hebt hervor.
- Jede Markierung heißt „Markierung 1: Titel“, die sichtbare Ziffer steht im Namen (WCAG 2.5.3).
- Markierungen auf das, worüber der Text spricht. Höchstens neun; mehr ist ein zweites Bild.
