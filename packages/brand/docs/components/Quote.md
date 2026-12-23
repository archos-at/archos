# Quote

Zitat aus einem Pilotbüro, groß gesetzt, ohne Linie oder Rahmen; optional mit Porträt rechts daneben.

**Props:** `quote` (ohne Anführungszeichen; werden als „…“ gesetzt), `name`, `role`, `office`; `portrait` – ein `<img>` im Format 4:5, `portrait-width` (440px) breit; `wide` – das Foto behält sein eigenes Querformat und nimmt 7 von 12 Spalten (für ein Gruppenfoto, das ein 4:5-Ausschnitt beschneiden würde); `credit` – Bildnachweis unter dem Foto in `caption` (12px), gedämpft: optional was das Foto zeigt („Teamfoto feld72“), dann die Rechteinhaber:in, je eine Zeile, die Links (Instagram, Website) nebeneinander darunter, jeder in einem neuen Tab (`.ui-quote-credit`, `.ui-quote-credit-holder`).

- Zitat höchstens 560px breit, `heading-2`. Nur echte, freigegebene Zitate mit Namen und Büro (z. B. „Ralph Reisinger · Architekt & Projektleiter, feld72“).
- Darunter mit 112px Abstand die Logos der Pilotbüros (`LogoRow`).
- **In einem Beitrag** (`ui-block`): über die ganze Lesespalte, ohne Porträt.
