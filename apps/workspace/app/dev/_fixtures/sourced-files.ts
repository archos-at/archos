import type { PageRegion } from '@/shared/page-region'
import { buildPdf, type PdfLine } from './sample-pdf'

interface Passage {
  page: number
  heading: string
  words: readonly string[]
}

export interface SampleSource {
  id: string
  fileName: string
  pages: number
  passages: readonly Passage[]
}

const id = (index: number): string => `0b6f1d52-6a1e-4c55-9a35-1f2f6f0c0e${String(index).padStart(2, '0')}`

export const SAMPLE_SOURCES = {
  hygiene: {
    id: id(1),
    fileName: 'OIB-RL_3_Ausgabe_Mai_2023.pdf',
    pages: 12,
    passages: [{ page: 10, heading: '5  Abgase, Abluft', words: ['Die Abluft aus Küchen ist so über Dach zu führen, dass Personen', 'durch Gerüche nicht belästigt werden und die Ausmündung', 'keine Öffnungen von Aufenthaltsräumen beeinträchtigt.'] }],
  },
  minutes: {
    id: id(2),
    fileName: 'Protokoll 14 Jour fixe Küche.pdf',
    pages: 2,
    passages: [
      { page: 1, heading: 'Punkt 3  Ausgabe', words: ['Die Lage der Ausgabe an der Süd- oder an der Ostseite bleibt offen.', 'Entscheidung im Termin mit dem Küchenplaner.'] },
      { page: 2, heading: 'Punkt 5  Sitzplätze', words: ['Für die Cafeteria werden 60 Sitzplätze angenommen.'] },
    ],
  },
  fireSafety: { id: id(3), fileName: 'Brandschutzkonzept Entwurf.pdf', pages: 9, passages: [{ page: 7, heading: 'Lüftungsleitungen', words: ['Leitungen durch Brandabschnitte erhalten Brandschutzklappen.'] }] },
  permit: { id: id(4), fileName: 'Baubewilligung Auszug.pdf', pages: 4, passages: [{ page: 3, heading: 'Auflage 7', words: ['Für die Abluft der Küche ist ein eigener Schacht vorzusehen.', 'Lage und Querschnitt sind vor Baubeginn nachzuweisen.'] }] },
  programme: { id: id(5), fileName: 'Raumprogramm 2024-118.pdf', pages: 8, passages: [{ page: 6, heading: 'Cafeteria', words: ['80 Sitzplätze, Ausgabe und Rückgabe mit kurzem Weg zur Küche.'] }] },
  schedule: { id: id(6), fileName: 'Terminplan KW 48.pdf', pages: 1, passages: [{ page: 1, heading: 'KW 48', words: ['Dienstag: Termin mit dem Küchenplaner.'] }] },
  reference: { id: id(7), fileName: 'Schulbau Küche und Ausgabe.pdf', pages: 5, passages: [{ page: 3, heading: 'Erfahrung aus dem Betrieb', words: ['Ausgabe und Rückgabe getrennt zu führen hat sich bewährt.', 'Die Wege der Kinder kreuzen sich nicht mehr.'] }] },
  mail: { id: id(8), fileName: 'Mail Küchenplaner 19.11.pdf', pages: 1, passages: [{ page: 1, heading: 'Termin', words: ['Bitte Lage des Schachts bis zum Termin klären.'] }] },
} as const satisfies Record<string, SampleSource>

export const sampleSources: readonly SampleSource[] = Object.values(SAMPLE_SOURCES)

const WIDTH = 595
const HEIGHT = 842
const TOP = 70
const LEFT = 64
const BODY = 12
const LINE = BODY + 8

const FILLER = [
  'Dieser Abschnitt beschreibt den Stand der Planung und die',
  'dazu getroffenen Annahmen. Änderungen sind mit Datum und',
  'Verfasser in der Liste am Ende des Dokuments geführt.',
]

const pageLines = (source: SampleSource, page: number): PdfLine[] => {
  const passage = source.passages.find((each) => each.page === page)
  const heading: PdfLine = [passage?.heading ?? `Seite ${page}`, 18, true]
  const filler = FILLER.map((text): PdfLine => [text, BODY, false])
  return [heading, ['', BODY, false], ...filler, ['', BODY, false], ...(passage?.words ?? FILLER).map((text): PdfLine => [text, BODY, false]), ['', BODY, false], ...filler]
}

/** Where a passage stands on its page, in the lines `buildPdf` sets. */
export function passageRegion({ words }: Passage): PageRegion {
  const first = TOP + (18 + 8) + LINE * (2 + FILLER.length)
  const longest = Math.max(...words.map((line) => line.length))
  return {
    box: [(LEFT - 6) / WIDTH, (first - BODY - 5) / HEIGHT, Math.min(1, (LEFT + longest * 6.1 + 6) / WIDTH), (first + (words.length - 1) * LINE + 8) / HEIGHT],
  }
}

export const sampleSourcePdf = (source: SampleSource): Uint8Array<ArrayBuffer> =>
  buildPdf(Array.from({ length: source.pages }, (_, index) => pageLines(source, index + 1)))
