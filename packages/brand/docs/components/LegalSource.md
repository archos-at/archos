# LegalSource

Eine Rechtsquelle, auf die sich ein Beitrag stützt: links Norm, Fundstelle, Fassung und Herausgeber, rechts der Wortlaut und der Weg zur Quelle. Komponente `apps/website/src/components/blocks/LegalSource.astro`, Vertrag `LegalSourceBlock` in `contracts.ts`, Styles `ui-sheet` und `ui-legal` in `css/blocks.css`.

**Props:** `title` („OIB-Richtlinie 2.2“), `section` („Punkt 5.1.1“, „§ 106 Abs. 2“), `version` („Ausgabe Mai 2023“), `issuer`, `excerpt`, `excerptLang`, `url` (nur https), `locale`.

- Gesetzt wie das Schriftfeld einer Zeichnung (`ui-sheet`): Haarlinie in `--ink` oben und unten, Namen links, Inhalt rechts, keine Fläche.
- Der Wortlaut als `<blockquote cite>` in `lead`: wörtlich, kurz, nie umformuliert. Ein deutscher Wortlaut in einem englischen Beitrag bleibt deutsch und bekommt `excerptLang: "de"`.
- „Zur Quelle“ als Textlink, daneben der Host in `ink-muted`, damit klar ist, wohin er führt. Der Linkname nennt für Screenreader auch Titel und Fundstelle.
- Nur geprüfte Fundstellen.
