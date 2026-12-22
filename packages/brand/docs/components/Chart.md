# Chart

Säulen- oder Liniendiagramm aus einer kleinen Tabelle, die die Redaktion tippt oder einfügt. Auf dem Server gezeichnet, ohne Script im Browser. Komponente `apps/website/src/components/blocks/Chart.astro`, Geometrie in `chart-model.ts`, Vertrag (`ChartBlock`) in `contracts.ts`, Styles in `css/blocks.css` (`ui-chart`).

## Form

- **Säulen** für Mengen je Kategorie, immer ab null. Gruppiert vergleicht Reihen nebeneinander, gestapelt zeigt Anteile an einer Summe (keine negativen Werte im Stapel).
- **Linie** für Verlauf über eine geordnete Achse (Kalenderwochen, Planstände). Darf mit `startAtZero: false` über null beginnen.
- Kein zweiter Wertebereich, keine Torte, kein 3D. Zwei Größen verschiedener Einheit sind zwei Diagramme.
- Der Titel ist die Aussage als Satz mit Punkt („Mit jedem Planstand ändern sich weniger Räume.“), die Unterzeile sagt, was gemessen wurde. Jede Zahl hat eine Quelle (`source` ist Pflicht, Belegpflicht).
