'use client'

import { notFound, useSearchParams } from 'next/navigation'
import { Suspense, useEffect, useState, type FC } from 'react'
import { I18nProvider } from '@/i18n'
import { MarkdownRenderer } from '@/shared/components/MarkdownRenderer'

const TABLES: { id: string; title: string; source: string }[] = [
  {
    id: 'pairs',
    title: 'Zwei Spalten',
    source: `| Geschoß | Lichte Raumhöhe |
|---|---|
| Erdgeschoß | 2,80 m |
| 1. Obergeschoß | 2,60 m |
| Dachgeschoß | 2,50 m |`,
  },
  {
    id: 'short',
    title: 'Drei kurze Spalten',
    source: `| Bauteil | GK 4 | GK 5 |
|---|---|---|
| Tragende Wände | R 60 | R 90 |
| Decken | REI 60 | REI 90 |
| Trennwände | EI 60 | EI 90 |
| Stiegenhaus | REI 60 | REI 90 |`,
  },
  {
    id: 'figures',
    title: 'Flächen mit Summe',
    source: `| Raum | NGF | Höhe | Belichtung |
|---|---:|---:|---:|
| Wohnküche | 32,40 m² | 2,60 m | 4,10 m² |
| Schlafzimmer | 14,20 m² | 2,60 m | 1,80 m² |
| Kinderzimmer | 12,05 m² | 2,60 m | 1,60 m² |
| Bad | 6,20 m² | 2,50 m | — |
| Vorraum | 5,80 m² | 2,50 m | — |
| **Summe** | **70,65 m²** | | **7,50 m²** |`,
  },
  {
    id: 'storeys',
    title: 'Geschoße, Räume und zwei Maße',
    source: `| Geschoß | Raum | Breite | Länge |
|---|---|---:|---:|
| Tiefgarage | U01.06 Gang | **1,30 m** | 4,37 m |
| Erdgeschoß | E00.15 Vorraum | 1,36 m | 5,53 m |
| 1. Obergeschoß | E01.13 Vorraum | 1,63 m | 5,99 m |
| 2. Obergeschoß | E02.09 Gang | 1,55 m | 17,32 m |
| Dachgeschoß | E03.11 Gang | 1,55 m | 3,00 m |`,
  },
  {
    id: 'mixed',
    title: 'Vier Spalten mit Text',
    source: `| Anforderung | Wert im Projekt | Grenzwert | Fundstelle |
|---|---|---|---|
| Fluchtweglänge Stiege 2 | 38 m | max. 40 m | OIB-RL 2, Pkt. 5.1.1 |
| Durchgangsbreite Hauptgang | 1,20 m | min. 1,20 m | OIB-RL 4, Pkt. 2.4.1 |
| Handlauf zweites Stiegenhaus | einseitig | beidseitig ab 1,20 m Laufbreite | OIB-RL 4, Pkt. 3.2.4 |`,
  },
  {
    id: 'status',
    title: 'Prüfung mit Status',
    source: `| Kriterium | Konzept | Status | Fundstelle |
|---|---|---|---|
| Stützen Untergeschoß | R 90 | erfüllt | [1] |
| Kellerdecke | R 90 | teilweise | [1] |
| Trennwände Brandabschnitt | REI 60 | nicht erfüllt | [2] |
| Dachdecke | — | offen | [2] |`,
  },
  {
    id: 'wide',
    title: 'Sieben Spalten',
    source: `| Tür | Geschoß | Breite | Höhe | Brandschutz | Schallschutz | Anschlag |
|---|---|---:|---:|---|---|---|
| T 0.01 | EG | 1,00 m | 2,10 m | EI₂ 30-C | 42 dB | links |
| T 0.02 | EG | 0,90 m | 2,10 m | EI₂ 30-C | 42 dB | rechts |
| T 1.01 | 1. OG | 0,80 m | 2,00 m | — | 32 dB | links |
| T 1.02 | 1. OG | 0,80 m | 2,00 m | — | 32 dB | rechts |
| T 2.01 | 2. OG | 0,90 m | 2,10 m | EI₂ 30-C | 42 dB | links |`,
  },
  {
    id: 'long-label',
    title: 'Lange erste Spalte, kurzer Wert',
    source: `| Anforderung aus der Einreichung | Wert |
|---|---:|
| Mindestbreite der Durchgänge im Erdgeschoß entlang der Hauptachse | 1,20 m |
| Hauptstiegenhausdruckbelüftungsanlagensteuerungskonzept | 30 Pa |
| Lichte Höhe | 2,60 m |`,
  },
  {
    id: 'file-name',
    title: 'Ein langes Wort ohne Trennstelle',
    source: `| Plan | Datei | Stand |
|---|---|---|
| Grundriss EG | Einreichung_Grundriss_Erdgeschoss_M100_Index_C_2026-11-24_freigegeben.pdf | Index C |
| Schnitt A | Schnitt_A.pdf | Index B |`,
  },
  {
    id: 'history',
    title: 'Verlauf mit Widerspruch und Lücke',
    source: `| Datum | Was | Wer | Quelle | Hinweis |
|---|---|---|---|---|
| 04.03.2026 | Einreichplan mit 16 cm Dämmung | Architektur | Einreichplan Blatt 7.pdf, S. 1 [1] | |
| 22.05.2026 | Bauphysik verlangt mindestens 18 cm | Bauphysik | Bericht Bauphysik.pdf, S. 12 [2] | |
| 10.06.2026 | Ausführung mit 18 cm festgelegt | Planungsteam | Protokoll 12.pdf, S. 2 [3] | |
| 09.09.2026 | Statik rechnet weiterhin mit 16 cm | Statik | Mail zur Attika [4] | **Widerspruch zu 22.05.2026** |
| | Zwischen Protokoll 13.pdf und Protokoll 15.pdf fehlt eine Nummer | | | **Lücke** |
| 14.10.2026 | Protokoll vom 14.10.2026 liegt nicht im Projekt | | | **Lücke** |
| 17.12.2026 | Rücklauf mit 20 cm | Prüfung | Detail A-07 Rücklauf.pdf, S. 1 [5] | Grund nicht festgehalten |`,
  },
  {
    id: 'prose',
    title: 'Sätze in den Zellen',
    source: `| Thema | Was die Richtlinie verlangt | Folge für das Projekt |
|---|---|---|
| Brandabschnitte | Die Netto-Grundfläche eines Brandabschnitts darf in oberirdischen Geschoßen 1.200 m² nicht überschreiten; bei einer Länge von mehr als 60 m ist zu teilen. | Das 2. OG hat 1.380 m² und braucht eine Brandwand an Achse C. |
| Rauchabzug | Stiegenhäuser brauchen an der obersten Stelle eine Rauchabzugseinrichtung mit 1 m² freiem Querschnitt. | Im Schnitt nicht eingetragen, bitte ergänzen. |`,
  },
]

const CHARS_PER_TICK = 4

function Table({ source, stream }: { source: string; stream: boolean }) {
  const [shown, setShown] = useState(stream ? 1 : source.length)
  const done = shown >= source.length
  useEffect(() => {
    if (done) return
    const timer = setTimeout(() => setShown((count) => count + CHARS_PER_TICK), 20)
    return () => clearTimeout(timer)
  }, [done, shown])
  return <MarkdownRenderer content={source.slice(0, shown)} isStreaming={!done} />
}

const Preview: FC = () => {
  const stream = useSearchParams().get('stream') === '1'
  return (
    <main data-testid="answer-tables-preview" className="text-foreground mx-auto flex w-full max-w-[760px] flex-col gap-8 p-4">
      {TABLES.map(({ id, title, source }) => (
        <section key={id} data-testid={`table-${id}`}>
          <h2 className="text-foreground text-sm font-semibold">{title}</h2>
          <Table source={source} stream={stream} />
        </section>
      ))}
    </main>
  )
}

export default function AnswerTablesPreviewPage() {
  if (process.env.NODE_ENV !== 'development') notFound()
  return (
    <I18nProvider initialLocale="de">
      <Suspense>
        <Preview />
      </Suspense>
    </I18nProvider>
  )
}
