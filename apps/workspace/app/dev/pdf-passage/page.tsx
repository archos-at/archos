'use client'

import { useEffect, useState, type FC } from 'react'
import { notFound, useSearchParams } from 'next/navigation'
import { PdfDocumentView } from '@/features/knowledge/components/pdf-document-view'
import { CitationDocumentDialog } from '@/features/chat/components/source-preview/citation-document-dialog'
import {
  buildCitationModel,
  resolveCitationTarget,
  type StoredDocumentRef,
} from '@/features/chat/lib/citations'
import type { CitationSource } from '@/features/chat/types'
import { assemblePdf, buildPdf, encryptedPdf, pdfString, type PdfLine } from '../_fixtures/sample-pdf'
import { PdfViewerDialog } from '@/features/knowledge/components/pdf-viewer-dialog'
import { SectionLabel } from '@/components/ui/section-label'

const FILE_NAME = 'bescheid_ba-2026-0417.pdf'
const TITLE = 'Bescheid BA-2026-0417'

const PAGES: readonly (readonly PdfLine[])[] = [
  [
    ['Bescheid der Baubehörde erster Instanz', 22, true],
    ['Geschäftszahl BA-2026-0417/12', 11, false],
    ['', 11, false],
    ['I. Spruch', 14, true],
    ['', 11, false],
    ['Der Antrag auf Erteilung der Baubewilligung für den Zubau eines', 11, false],
    ['Stiegenhauses an der Nordfassade wird gemäß § 70 der Bauordnung', 11, false],
    ['bewilligt. Die Auflagen der Punkte 1 bis 7 sind Bestandteil dieses', 11, false],
    ['Bescheides.', 11, false],
    ['', 11, false],
    ['II. Auflagen', 14, true],
    ['', 11, false],
    ['1. Die Fertigstellung der Bauarbeiten ist der Behörde binnen vier', 11, false],
    ['Wochen schriftlich anzuzeigen. Der Anzeige sind die Bestätigungen', 11, false],
    ['der ausführenden Unternehmen anzuschließen.', 11, false],
    ['', 11, false],
    ['2. Die beiden voneinander unabhängigen Fluchtwege je Nutzungs-', 11, false],
    ['einheit sind während der gesamten Bauführung freizuhalten.', 11, false],
    ['', 11, false],
    ['3. Die Standsicherheit des bestehenden Dachstuhls ist vor Beginn', 11, false],
    ['der Arbeiten durch einen Sachverständigen zu beurteilen.', 11, false],
  ],
  [
    ['III. Begründung', 14, true],
    ['', 11, false],
    ['Das Bauvorhaben entspricht den Bestimmungen der OIB-Richtlinie 2', 11, false],
    ['in der Fassung 2023. Einwendungen der Nachbarn wurden innerhalb', 11, false],
    ['der Frist nicht erhoben.', 11, false],
    ['', 11, false],
    ['Die Rauchableitung des Stiegenhauses wurde durch den', 11, false],
    ['Brandschutzsachverständigen geprüft und für ausreichend befunden.', 11, false],
    ['', 11, false],
    ['Die Abstandsflächen zur nördlichen Grundgrenze bleiben', 11, false],
    ['unverändert; der Zubau liegt zur Gänze innerhalb der', 11, false],
    ['bebaubaren Fläche.', 11, false],
  ],
  [
    ['IV. Rechtsmittelbelehrung', 14, true],
    ['', 11, false],
    ['Gegen diesen Bescheid kann binnen vier Wochen ab Zustellung', 11, false],
    ['Beschwerde beim Landesverwaltungsgericht erhoben werden.', 11, false],
    ['', 11, false],
    ['Die Beschwerde ist bei der Behörde einzubringen, die den', 11, false],
    ['Bescheid erlassen hat.', 11, false],
  ],
]

const CITED_PASSAGE =
  'Die beiden voneinander unabhängigen Fluchtwege je Nutzungseinheit sind während der gesamten Bauführung freizuhalten.'

const PLAN_FILE = 'einreichplan_eg.pdf'
const PLAN_TITLE = 'Einreichplan Erdgeschoss'
const PLAN_WIDTH = 842
const PLAN_HEIGHT = 595

const planContent = (): string => {
  const ops: string[] = ['0 0 0 RG']
  const rect = (x: number, y: number, w: number, h: number, width = 0.8) =>
    ops.push(`${width} w ${x} ${y} ${w} ${h} re S`)
  const line = (x1: number, y1: number, x2: number, y2: number, width = 0.5) =>
    ops.push(`${width} w ${x1} ${y1} m ${x2} ${y2} l S`)
  const text = (x: number, y: number, size: number, value: string, bold = false) =>
    ops.push(`BT /${bold ? 'F2' : 'F1'} ${size} Tf 1 0 0 1 ${x} ${y} Tm (${pdfString(value)}) Tj ET`)

  rect(60, 90, 380, 400, 2.4)
  line(60, 300, 250, 300, 1.2)
  line(250, 90, 250, 300, 1.2)
  rect(270, 320, 150, 140, 0.8)
  for (let step = 0; step <= 10; step += 1) line(270, 320 + step * 14, 420, 320 + step * 14, 0.6)
  line(345, 330, 345, 450, 0.4)
  text(90, 400, 10, 'Foyer')
  text(100, 190, 10, 'Seminar')
  text(300, 200, 10, 'Innenhof')
  text(285, 466, 9, 'Sitztreppe')
  text(60, 505, 12, 'Grundriss EG  1:100', true)

  line(500, 260, 800, 260, 1.6)
  line(500, 430, 800, 430, 1.6)
  for (let step = 0; step < 8; step += 1) {
    const x = 560 + step * 22
    const y = 260 + step * 18
    line(x, y, x, y + 18, 0.8)
    line(x, y + 18, x + 22, y + 18, 0.8)
  }
  text(500, 445, 12, 'Schnitt A-A  1:100', true)

  rect(600, 40, 220, 70, 0.8)
  text(612, 88, 10, 'Zubau Volksschule Nord', true)
  text(612, 70, 9, 'Einreichplan  Plan-Nr. EP-02')
  text(612, 54, 9, 'Architektur Muster ZT GmbH')
  return ops.join('\n') + '\n'
}

const buildPlanPdf = (): Uint8Array<ArrayBuffer> => {
  const content = planContent()
  const objects = [
    '<</Type/Catalog/Pages 2 0 R>>',
    '<</Type/Pages/Kids[3 0 R]/Count 1>>',
    `<</Type/Page/Parent 2 0 R/MediaBox[0 0 ${PLAN_WIDTH} ${PLAN_HEIGHT}]` +
      '/Resources<</Font<</F1 5 0 R/F2 6 0 R>>>>/Contents 4 0 R>>',
    `<</Length ${content.length}>>\nstream\n${content}endstream`,
    '<</Type/Font/Subtype/Type1/BaseFont/Helvetica/Encoding/WinAnsiEncoding>>',
    '<</Type/Font/Subtype/Type1/BaseFont/Helvetica-Bold/Encoding/WinAnsiEncoding>>',
  ]
  return assemblePdf(objects)
}

const planBox = (x0: number, y0: number, x1: number, y1: number): [number, number, number, number] => [
  +(x0 / PLAN_WIDTH).toFixed(4),
  +(1 - y1 / PLAN_HEIGHT).toFixed(4),
  +(x1 / PLAN_WIDTH).toFixed(4),
  +(1 - y0 / PLAN_HEIGHT).toFixed(4),
]

const PLAN_REGIONS = [
  { box: planBox(48, 80, 452, 522), label: 'Grundriss EG' },
  { box: planBox(490, 250, 810, 462), label: 'Schnitt A-A' },
]

const PLAN_SOURCES: CitationSource[] = [
  {
    id: 'plan-1',
    content: `[KB] ${PLAN_FILE}, p.1`,
    citationKey: `${PLAN_FILE}, p.1`,
    documentId: `doc:proj_demo:${PLAN_FILE}`,
    fileName: PLAN_FILE,
    collection: 'proj_demo',
    shelf: 'project',
    title: PLAN_TITLE,
    origin: 'kb',
    kind: 'project',
    lane: 'project',
    laneLabel: 'Projektwissen',
    sourceType: 'knowledge_layer',
    page: 1,
    number: 1,
    isCited: true,
    snippet:
      '[DRAWING from page 1] Grundriss EG 1:100: Foyer, Seminarraum und eine Sitztreppe mit elf Stufen zum Innenhof. Schnitt A-A durch die Sitztreppe.',
    regions: PLAN_REGIONS,
    timestamp: new Date('2026-09-29T10:30:00'),
  },
]

const locus = (page: number, snippet: string, number?: number): CitationSource => ({
  id: `bescheid-${page}`,
  content: `[KB] ${FILE_NAME}, p.${page}\n${snippet}`,
  citationKey: `${FILE_NAME}, p.${page}`,
  documentId: `doc:base_corpus:${FILE_NAME}`,
  fileName: FILE_NAME,
  collection: 'base_corpus',
  title: TITLE,
  origin: 'kb',
  kind: 'building_law',
  lane: 'building_law_oib',
  laneLabel: 'Bescheid',
  sourceType: 'knowledge_layer',
  page,
  number,
  isCited: number !== undefined,
  timestamp: new Date('2026-07-28T14:30:00'),
})

const READ_AT_THREE = [
  locus(1, CITED_PASSAGE, 1),
  locus(2, 'Die Rauchableitung des Stiegenhauses wurde durch den Brandschutzsachverständigen geprüft und für ausreichend befunden.', 2),
  locus(3, 'Gegen diesen Bescheid kann binnen vier Wochen ab Zustellung Beschwerde beim Landesverwaltungsgericht erhoben werden.'),
]

const READ_AT_ONE = [locus(1, CITED_PASSAGE, 1)]

const LAW_FILE = 'oib-rl-2_2023.pdf'
const LAW_TITLE = 'OIB-Richtlinie 2 — Brandschutz, Ausgabe Mai 2023'

const LAW_PASSAGES: readonly { page: number; clause: string; text: string; number?: number }[] = [
  { page: 1, clause: '0', number: 1, text: 'Die zitierten Normen und sonstigen technischen Regelwerke gelten in der im Dokument angeführten Fassung.' },
  { page: 1, clause: '2.1', number: 3, text: 'Tragende Bauteile müssen im Brandfall die geforderte Tragfähigkeit behalten.' },
  { page: 2, clause: '3.1', number: 5, text: 'Gebäude sind in Brandabschnitte zu unterteilen.' },
  { page: 2, clause: '3.2', number: 6, text: 'Brandabschnitte dürfen eine Netto-Grundfläche von 1.200 m² nicht überschreiten.' },
  { page: 3, clause: '5.1', number: 8, text: 'Fluchtwege müssen bis zu einem sicheren Ort des angrenzenden Geländes führen.' },
  { page: 3, clause: '5.2', text: 'Die Gehlinie darf eine Länge von 40 m nicht überschreiten.' },
  { page: 3, clause: '7.1', number: 9, text: 'Rauchabzugseinrichtungen sind an der obersten Stelle des Treppenhauses anzuordnen.' },
]

const wrap = (text: string): PdfLine[] => {
  const lines: PdfLine[] = []
  let line = ''
  for (const word of text.split(' ')) {
    if (line && (line + ' ' + word).length > 62) {
      lines.push([line, 11, false])
      line = word
    } else line = line ? `${line} ${word}` : word
  }
  if (line) lines.push([line, 11, false])
  return lines
}

const LAW_PAGES: readonly (readonly PdfLine[])[] = [1, 2, 3].map((page) => [
  [`OIB-Richtlinie 2 · Brandschutz · Seite ${page}`, 9, false],
  ['', 11, false],
  ...LAW_PASSAGES.filter((passage) => passage.page === page).flatMap((passage): PdfLine[] => [
    [`${passage.clause} ${passage.clause === '0' ? 'Vorbemerkungen' : 'Anforderungen'}`, 14, true],
    ['', 11, false],
    ...wrap(passage.text),
    ['', 11, false],
  ]),
])

const LAW_SOURCES: CitationSource[] = LAW_PASSAGES.map((passage, index) => ({
  id: `law-${index}`,
  content: `[KB] ${LAW_FILE}, p.${passage.page}\n${passage.text}`,
  citationKey: `${LAW_FILE}, p.${passage.page}`,
  documentId: `doc:base_corpus:${LAW_FILE}`,
  fileName: LAW_FILE,
  collection: 'base_corpus',
  title: LAW_TITLE,
  origin: 'kb',
  kind: 'building_law',
  lane: 'building_law_oib',
  laneLabel: 'Baurecht & Richtlinien',
  sourceType: 'knowledge_layer',
  page: passage.page,
  clause: passage.clause,
  number: passage.number,
  isCited: passage.number !== undefined,
  snippet: passage.text,
  timestamp: new Date('2026-12-16T14:13:00'),
}))


const SelectOnLoad: FC<{ contains: string }> = ({ contains }) => {
  useEffect(() => {
    let attempts = 0
    let timer = 0
    const tick = (): void => {
      const run = [...document.querySelectorAll('.pdf-text-layer span')].find((span) =>
        span.textContent?.includes(contains)
      )
      const frame = document.querySelector('[data-testid="pdf-scroll"]')
      if (run && frame) {
        const range = document.createRange()
        range.selectNodeContents(run)
        const selection = window.getSelection()
        selection?.removeAllRanges()
        selection?.addRange(range)
        frame.dispatchEvent(new Event('pointerup', { bubbles: true }))
        return
      }
      if (attempts++ > 80) return
      timer = window.setTimeout(tick, 50)
    }
    tick()
    return () => window.clearTimeout(timer)
  }, [contains])

  return null
}

const SearchOnLoad: FC<{ query: string }> = ({ query }) => {
  useEffect(() => {
    let attempts = 0
    let timer = 0
    const tick = (): void => {
      const scope = document.querySelector('[data-search-on-load]')
      const frame = scope?.querySelector<HTMLElement>('[data-testid="pdf-scroll"]')
      if (frame && scope?.querySelector('[data-page]')) {
        frame.dispatchEvent(new KeyboardEvent('keydown', { key: 'f', ctrlKey: true, bubbles: true }))
        window.setTimeout(() => {
          const field = scope.querySelector<HTMLInputElement>('input[type="search"]')
          if (!field) return
          const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
          setValue?.call(field, query)
          field.dispatchEvent(new Event('input', { bubbles: true }))
        }, 100)
        return
      }
      if (attempts++ > 80) return
      timer = window.setTimeout(tick, 50)
    }
    tick()
    return () => window.clearTimeout(timer)
  }, [query])
  return null
}

const useBlobUrl = (build: () => Uint8Array<ArrayBuffer>): string | null => {
  const [url, setUrl] = useState<string | null>(null)
  useEffect(() => {
    const next = URL.createObjectURL(new Blob([build()], { type: 'application/pdf' }))
    setUrl(next)
    return () => URL.revokeObjectURL(next)
  }, [build])
  return url
}

const buildPermitDecision = (): Uint8Array<ArrayBuffer> => buildPdf(PAGES)

const StatesPreview = () => {
  const permitDecision = useBlobUrl(buildPermitDecision)
  const locked = useBlobUrl(encryptedPdf)
  const pane = 'flex min-w-0 flex-col rounded-lg border border-border bg-card p-3'
  return (
    <div className="grid h-[calc(100dvh-3rem)] grid-cols-[minmax(0,1fr)_340px] grid-rows-2 gap-4">
      <div className={`${pane} row-span-1`} data-search-on-load>
        <SectionLabel as="p" className="mb-2 shrink-0">Suche im Dokument</SectionLabel>
        {permitDecision && <PdfDocumentView src={permitDecision} title={`${TITLE}.pdf`} />}
        <SearchOnLoad query="Fluchtwege" />
      </div>
      <div className={`${pane} row-span-2`}>
        <SectionLabel as="p" className="mb-2 shrink-0">Schmale Bühne (Chat-Seitenleiste)</SectionLabel>
        {permitDecision && <PdfDocumentView src={permitDecision} title={`${TITLE}.pdf`} page={2} />}
      </div>
      <div className="grid min-h-0 grid-cols-2 gap-4">
        <div className={pane}>
          <SectionLabel as="p" className="mb-2 shrink-0">Nicht lesbar</SectionLabel>
          <PdfDocumentView src="/dev/does-not-exist.pdf" title="kaputt.pdf" />
        </div>
        <div className={pane}>
          <SectionLabel as="p" className="mb-2 shrink-0">Kennwortgeschützt</SectionLabel>
          {locked && <PdfDocumentView src={locked} title="geschuetzt.pdf" />}
        </div>
      </div>
    </div>
  )
}

const EnlargedPreview = () => {
  const permitDecision = useBlobUrl(buildPermitDecision)
  return permitDecision ? (
    <PdfViewerDialog open onOpenChange={() => {}} fileName={FILE_NAME} title={`${TITLE}.pdf`} src={permitDecision} />
  ) : null
}

const DialogPreview = ({
  sources,
  src,
  fileName = FILE_NAME,
  storedDocuments,
}: {
  sources: CitationSource[]
  src: string
  fileName?: string
  storedDocuments?: StoredDocumentRef[]
}) => {
  const [document] = buildCitationModel({ citations: sources })
  const [activeLocus, setActiveLocus] = useState(document?.loci[0])
  if (!document) return null
  const target = resolveCitationTarget(document, {
    locus: activeLocus,
    baseCorpusFiles: storedDocuments ? [] : [fileName],
    storedDocuments,
  })
  if (target.kind !== 'document') return null
  return (
    <CitationDocumentDialog
      target={target}
      citation={{ document, locus: activeLocus }}
      activeLocus={activeLocus}
      onSelectLocus={setActiveLocus}
      src={src}
      open
      onOpenChange={() => {}}
    />
  )
}

const buildLawText = (): Uint8Array<ArrayBuffer> => buildPdf(LAW_PAGES)

const LawPreview = () => {
  const src = useBlobUrl(buildLawText)
  return src ? <DialogPreview sources={LAW_SOURCES} src={src} fileName={LAW_FILE} /> : null
}

const PlanPreview = () => {
  const [src, setSrc] = useState<string | null>(null)
  useEffect(() => {
    const url = URL.createObjectURL(new Blob([buildPlanPdf()], { type: 'application/pdf' }))
    setSrc(url)
    return () => URL.revokeObjectURL(url)
  }, [])
  return src ? (
    <DialogPreview
      sources={PLAN_SOURCES}
      src={src}
      fileName={PLAN_FILE}
      storedDocuments={[
        { id: 'plan-eg', filename: PLAN_FILE, contentType: 'application/pdf', shelf: 'project' },
      ]}
    />
  ) : null
}

export default function PdfPassagePreviewPage() {
  if (process.env.NODE_ENV !== 'development') notFound()
  const variant = useSearchParams()?.get('variant')
  const [src, setSrc] = useState<string | null>(null)

  useEffect(() => {
    const url = URL.createObjectURL(new Blob([buildPdf(PAGES)], { type: 'application/pdf' }))
    setSrc(url)
    return () => URL.revokeObjectURL(url)
  }, [])

  if (variant === 'states') {
    return (
      <div className="min-h-dvh bg-background p-6">
        <StatesPreview />
      </div>
    )
  }

  if (variant === 'enlarged') {
    return (
      <div className="min-h-dvh bg-background p-6">
        <EnlargedPreview />
      </div>
    )
  }

  if (variant === 'law') {
    return (
      <div className="min-h-dvh bg-background p-6">
        <style>{`.animate-passage-ping { animation: none; }`}</style>
        <LawPreview />
      </div>
    )
  }

  if (variant === 'plan') {
    return (
      <div className="min-h-dvh bg-background p-6">
        {/* At rest, for the reason the other dialog shots give. */}
        <style>{`.animate-passage-ping { animation: none; }`}</style>
        <PlanPreview />
      </div>
    )
  }

  if (variant === 'citation' || variant === 'single' || variant === 'quote') {
    return (
      <div className="min-h-dvh bg-background p-6">
        {/* The mark at REST. These three shots are about the dialog, not about
            the arrival pulse — which has its own frozen pane in the default
            variant — and an animation still running makes the capture depend on
            when the harness got there: the light and dark shots come off one
            page load, so they landed on different frames of the same swell and
            every re-capture produced a different pair. */}
        <style>{`.animate-passage-ping { animation: none; }`}</style>
        {variant === 'quote' && <SelectOnLoad contains="Standsicherheit" />}
        {src && (
          <DialogPreview
            sources={variant === 'single' ? READ_AT_ONE : READ_AT_THREE}
            src={src}
          />
        )}
      </div>
    )
  }

  if (variant === 'text') {
    return (
      <div className="min-h-dvh bg-background p-6">
        {/* The layer ships transparent over the canvas, so alignment is
            invisible by construction — and a layer that has drifted selects the
            wrong words with no sign that anything is wrong. Painting it is the
            only way a screenshot can hold that evidence. */}
        <style>{`
          [data-textlayer-visible] .pdf-text-layer span {
            color: color-mix(in oklch, var(--source-law) 85%, transparent);
            background-color: color-mix(in oklch, var(--source-law) 10%, transparent);
          }
        `}</style>
        <h1 className="mb-1 text-lg font-semibold text-foreground">Textlayer über der Seite</h1>
        <p className="mb-4 max-w-3xl text-sm text-muted-foreground">
          Die Seite wird als Bild gerendert; darüber liegt der echte Text der Seite, unsichtbar und
          auswählbar. Hier ist er eingefärbt: Jede Zeile muss auf den Glyphen darunter liegen —
          sonst markiert eine Auswahl die falschen Wörter.
        </p>
        <div
          data-textlayer-visible
          className="flex h-[760px] flex-col rounded-lg border border-border bg-card p-3"
        >
          {src && <PdfDocumentView src={src} title={`${TITLE}.pdf`} page={1} />}
        </div>
      </div>
    )
  }

  return (
    <div className="min-h-dvh bg-background p-6 phone:p-4">
      {/* Freezing the pulse is what makes this capturable. A negative delay
          starts the animation part-way through and `paused` holds it there, so
          the left pane is always the same frame of the swell.

          -0.055s is not a guess. The ping runs 1.15s on cubic-bezier(0.16, 1,
          0.3, 1), whose eased output reaches the 30% keyframe — the peak — at
          roughly 4.7% of the duration, because that curve spends almost all of
          its range in the first sliver of its domain. Freezing any later lands
          in the settle, where the two panes look identical. */}
      <style>{`
        [data-passage-state='arriving'] .animate-passage-ping {
          animation-delay: -0.055s;
          animation-play-state: paused;
        }
        [data-passage-state='resting'] .animate-passage-ping {
          animation: none;
        }
      `}</style>

      <h1 className="mb-1 text-lg font-semibold text-foreground">Fundstelle im PDF</h1>
      <p className="mb-4 max-w-3xl text-sm text-muted-foreground">
        Die zitierte Passage wird im Textlayer der Seite gesucht und markiert — links der
        ankommende Impuls, rechts die bleibende Markierung. Der Ausschnitt ist über zwei Zeilen
        umbrochen und im Zitat ohne Trennstrich zitiert.
      </p>

      {/* Stacked on a phone: two passages side by side at 393px were two
          165px columns of unreadable page, with the zoom controls pushed off
          the screen. Each pane is a phone's worth of height, one under the other. */}
      <div className="flex flex-col gap-4 sm:flex-row">
        {(['arriving', 'resting'] as const).map((state) => (
          <div
            key={state}
            data-passage-state={state}
            className="flex h-[760px] min-w-0 flex-1 flex-col rounded-lg border border-border bg-card p-3 phone:h-[75dvh] phone:p-2"
          >
            <SectionLabel as="p" className="mb-2 shrink-0">
              {state === 'arriving' ? 'Beim Öffnen' : 'Danach'}
            </SectionLabel>
            {src && (
              <PdfDocumentView
                src={src}
                title={`${TITLE}.pdf`}
                page={1}
                highlight={CITED_PASSAGE}
                highlightColor="var(--source-law)"
              />
            )}
          </div>
        ))}
      </div>
    </div>
  )
}
