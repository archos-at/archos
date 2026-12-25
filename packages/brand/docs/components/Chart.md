# Chart

Balken- oder Liniendiagramm aus einer kleinen Tabelle, die die Redaktion tippt oder einfügt. Auf dem Server gezeichnet, ohne Script im Browser. Komponente `apps/website/src/components/blocks/Chart.astro`, Geometrie in `chart-model.ts`, Vertrag `ChartBlock` in `contracts.ts`, Styles `ui-chart` in `css/blocks.css`.

- **Balken** liegen: Die Beschriftung liest sich als Zeile, der Wert steht am Ende des Balkens, eine Achse entfällt. Immer ab null. Mehrere Reihen untereinander oder gestapelt; im Stapel keine negativen Werte. Balken 24px, bei mehreren Reihen 18px, dazwischen 2px Grund.
- **Linie** für Verlauf über eine geordnete Achse (Kalenderwochen, Planstände), 2px, Punkt nur am Ende. Darf mit `startAtZero: false` über null beginnen.
- Höchstens drei Reihen, drei Stufen der einen Tinte: `--ink`, `--ink-muted`, `--line-strong`. Linien unterscheiden sich zusätzlich im Strich.
- Ab zwei Reihen eine Legende; Linien tragen ihren Namen am Ende, sobald dafür Platz ist und die Enden weit genug auseinanderliegen.
- Kein zweiter Wertebereich, keine Torte, kein 3D. Zwei Größen verschiedener Einheit sind zwei Diagramme.
- Der Titel ist die Aussage als Satz mit Punkt („Mit jedem Planstand ändern sich weniger Räume.“), die Unterzeile sagt, was gemessen wurde. Jede Zahl hat eine Quelle (`source` ist Pflicht).
- Dieselben Werte stehen als Tabelle für Screenreader bereit.
