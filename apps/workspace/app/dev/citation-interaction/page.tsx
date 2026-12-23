'use client'

import { useEffect, useLayoutEffect, useState, type FC, type ReactNode } from 'react'
import { useSearchParams } from 'next/navigation'
import { AgentResponse } from '@/features/chat/components/AgentResponse'
import { CitationSheet } from '@/features/chat/components/CitationMarker'
import { CitationPeek } from '@/features/chat/components/CitationPeek'
import { CitationTitle } from '@/features/chat/components/CitationTitle'
import { buildCitationModel, type CitationRef } from '@/features/chat/lib/citations'
import { useChatStore } from '@/features/chat/store'
import type { CitationSource } from '@/features/chat/types'
import type { DocumentVersionListResponse, DocumentVersionView } from '@/lib/documents/lifecycle-types'
import type { RevisionRef } from '@/lib/documents/revision-links'

const at = new Date('2026-07-28T14:30:00')
const OIB = 'oib-rl_2.1_ausgabe_mai_2023.pdf'

const locus = (page: number, number: number, snippet?: string): CitationSource => ({
  id: `oib-${page}`,
  content: snippet ? `[KB] ${OIB}, p.${page}\n${snippet}` : `[KB] ${OIB}, p.${page}`,
  citationKey: `${OIB}, p.${page}`,
  documentId: `doc:base_corpus:${OIB}`,
  fileName: OIB,
  collection: 'base_corpus',
  title: 'OIB-Richtlinie 2.1, Ausgabe Mai 2023',
  origin: 'kb',
  kind: 'building_law',
  lane: 'building_law_oib',
  laneLabel: 'OIB-Richtlinie',
  sourceType: 'knowledge_layer',
  page,
  number,
  isCited: true,
  timestamp: at,
})

const citations: CitationSource[] = [
  locus(
    5,
    1,
    'Garagen mit mehr als 250 m² Nutzfläche sind mit einer mechanischen Entlüftung auszustatten.'
  ),
  locus(12, 2, 'Der zweite Fluchtweg darf über eine Außentreppe geführt werden.'),
  locus(18, 3),
  {
    id: 'ris',
    url: 'https://www.ris.bka.gv.at/GeltendeFassung.wxe?Abfrage=LrW&Gesetzesnummer=20000006',
    content: '[RIS] Bauordnung für Wien § 108',
    title: 'Bauordnung für Wien § 108 — Fluchtwege',
    origin: 'ris',
    kind: 'building_law',
    lane: 'building_law_state',
    laneLabel: 'Landesrecht',
    bindingNote: 'Macht die OIB-Richtlinien in Wien verbindlich (WBTV 2020).',
    number: 4,
    isCited: true,
    timestamp: at,
  },
]

const answer = [
  'Für eine Garage dieser Größe sind zwei Fluchtwege erforderlich [1]. Der zweite',
  'darf als Außentreppe ausgeführt werden [2], sofern die Rauchableitung den',
  'Anforderungen der Richtlinie entspricht [3]. Beide Anforderungen stehen in',
  'derselben Richtlinie [2][3]. In Wien ist diese Richtlinie über die Bauordnung',
  'verbindlich gestellt [4].',
  '',
  '## Quellen',
  `- [1] [KB] ${OIB}, p.5`,
  `- [2] [KB] ${OIB}, p.12`,
  `- [3] [KB] ${OIB}, p.18`,
  '- [4] [RIS] Bauordnung für Wien § 108 — https://www.ris.bka.gv.at/GeltendeFassung.wxe?Abfrage=LrW&Gesetzesnummer=20000006',
].join('\n')

const PLAN = 'EG_Grundriss.pdf'
const PLAN_DOCUMENT = '6f1d2c34-0000-4000-8000-000000000001'

const planVersion = (number: number, state: DocumentVersionView['state']): DocumentVersionView => ({
  id: `6f1d2c34-0000-4000-8000-00000000000${number}`,
  documentId: PLAN_DOCUMENT,
  versionNumber: number,
  state,
  contentType: 'application/pdf',
  fileSize: null,
  contentHash: null,
  submittedBy: null,
  submittedAt: null,
  reviewedBy: null,
  reviewedAt: null,
  approvedBy: null,
  approvedAt: null,
  publishedBy: null,
  publishedAt: null,
  reviewComment: null,
  createdBy: 'user_preview',
  createdAt: at.toISOString(),
  updatedAt: at.toISOString(),
  bytesReadable: true,
})

const SUPERSEDED = planVersion(2, 'superseded')
const CURRENT = planVersion(3, 'published')
const DRAFT = planVersion(4, 'draft')

const PLAN_VERSIONS: DocumentVersionListResponse = {
  documentId: PLAN_DOCUMENT,
  lifecycle: 'active',
  publishedVersionId: CURRENT.id,
  versions: [DRAFT, CURRENT, SUPERSEDED],
}

const planRef = ({ id, versionNumber }: DocumentVersionView, title = 'EG Grundriss'): CitationRef | null => {
  const [document] = buildCitationModel({
    citations: [
      {
        id: `plan-v${versionNumber}`,
        content: `[KB] ${PLAN}, p.1`,
        citationKey: `${PLAN}, p.1`,
        fileName: PLAN,
        storedDocumentId: PLAN_DOCUMENT,
        line: { version: { id, number: versionNumber } },
        collection: 'proj_1',
        title,
        origin: 'kb',
        kind: 'project',
        shelf: 'project',
        page: 1,
        number: 1,
        isCited: true,
        timestamp: at,
      },
    ],
  })
  return document ? { document, locus: document.loci[0] } : null
}

const REPLACEMENT: RevisionRef = { id: 'doc-c', filename: 'EG_Grundriss_Index_C_2026-08-14.pdf' }
const LONG_TITLE = 'EG Grundriss, Index B — Ausführungsplanung Bauteil Nord mit Tiefgarage und Technikzentrale'
const LONG_QUOTE = [
  'Die Wand in Achse 3 liegt in der Flucht der Stütze C3 und wird als tragende Stahlbetonwand mit 25 cm ausgeführt.',
  'Öffnungen in dieser Wand sind mit der Tragwerksplanung abzustimmen; Durchbrüche über 30 cm erhalten einen Sturz.',
  'Die Brandabschnittsbildung zur Tiefgarage erfolgt über diese Wand (REI 90), Türen in T30-RS.',
  'Die Fuge zur Bestandsdecke ist schalltechnisch zu entkoppeln.',
].join(' ')

interface PeekState {
  key: string
  label: string
  citation: CitationRef | null
  snippet: string
  supersededBy?: RevisionRef
}

const PEEK_STATES: PeekState[] = [
  {
    key: 'plain',
    label: 'Current version v3',
    citation: planRef(CURRENT),
    snippet: 'Die Wand in Achse 3 liegt 12 cm weiter westlich.',
  },
  {
    key: 'older',
    label: 'Older version v2, v3 is current',
    citation: planRef(SUPERSEDED),
    snippet: 'Die Wand in Achse 3 liegt in der Flucht der Stütze.',
  },
  {
    key: 'draft',
    label: 'Draft v4, not signed off',
    citation: planRef(DRAFT),
    snippet: 'Die Wand in Achse 3 entfällt.',
  },
  {
    key: 'replaced',
    label: 'A file since replaced, long title and quote',
    citation: planRef(CURRENT, LONG_TITLE),
    snippet: LONG_QUOTE,
    supersededBy: REPLACEMENT,
  },
  {
    key: 'replaced-older',
    label: 'Replaced, and an older version of it',
    citation: planRef(SUPERSEDED),
    snippet: 'Die Wand in Achse 3 liegt in der Flucht der Stütze.',
    supersededBy: REPLACEMENT,
  },
  {
    key: 'replaced-draft',
    label: 'Replaced, and a draft of it',
    citation: planRef(DRAFT),
    snippet: 'Die Wand in Achse 3 entfällt.',
    supersededBy: REPLACEMENT,
  },
]

const StatePeek: FC<{ state: PeekState }> = ({ state }) =>
  state.citation ? (
    <div className="flex w-80 flex-col gap-1" data-peek-state={state.key}>
      <p className="text-xs font-medium text-muted-foreground">{state.label}</p>
      <div className="rounded-lg border bg-popover p-3">
        <CitationPeek
          citation={state.citation}
          pressedNumber={state.citation.locus?.number}
          snippet={state.snippet}
          supersededBy={state.supersededBy}
          onOpen={() => {}}
        />
      </div>
    </div>
  ) : null

/** `?sheet=<state>` opens that state in the phone's bottom sheet, as a touch screen shows it. */
const SheetOnLoad: FC = () => {
  const params = useSearchParams()
  const [open, setOpen] = useState(true)
  const state = PEEK_STATES.find((each) => each.key === params?.get('sheet'))
  if (!state?.citation) return null
  return (
    <CitationSheet
      open={open}
      onOpenChange={setOpen}
      title={<CitationTitle pressedNumber={state.citation.locus?.number} document={state.citation.document} />}
      onReturnFocus={() => {}}
    >
      <CitationPeek
        citation={state.citation}
        snippet={state.snippet}
        supersededBy={state.supersededBy}
        presentation="sheet"
        onOpen={() => setOpen(false)}
      />
    </CitationSheet>
  )
}

/** Inside a project, as the plans are: their peeks lead on to the project's files. */
const InProject: FC = () => {
  useLayoutEffect(() => {
    const previous = useChatStore.getState().projectId
    useChatStore.setState({ projectId: 'preview-project' })
    return () => {
      useChatStore.setState({ projectId: previous })
    }
  }, [])
  return null
}

const Block: FC<{ title: string; note: string; children: ReactNode; testId?: string }> = ({
  title,
  note,
  children,
  testId,
}) => (
  <section data-testid={testId} className="flex flex-col gap-2">
    <div>
      <h2 className="text-sm font-semibold text-foreground">{title}</h2>
      <p className="max-w-2xl text-xs text-muted-foreground">{note}</p>
    </div>
    {children}
  </section>
)

const OpenOnLoad: FC = () => {
  const params = useSearchParams()
  const which = params?.get('open')

  useEffect(() => {
    if (!which) return
    const timers: number[] = []

    const press = (selector: string, then?: () => void): void => {
      let attempts = 0
      const tick = (): void => {
        const target = document.querySelector<HTMLButtonElement>(selector)
        if (target) {
          target.focus()
          target.click()
          then?.()
          return
        }
        if (attempts++ > 60) return
        timers.push(window.setTimeout(tick, 50))
      }
      tick()
    }

    press('[data-citation-marker]', () =>
      which === 'dialog' ? press('[data-citation-open]') : undefined
    )

    return () => timers.forEach((timer) => window.clearTimeout(timer))
  }, [which])

  return null
}

/** Installed before any passive effect, so the peeks' first version request already meets it. */
const FixtureListings: FC = () => {
  useLayoutEffect(() => {
    const real = window.fetch
    const answers: Record<string, unknown> = {
      '/api/knowledge-base': { files: [{ fileName: OIB, state: 'ingested' }] },
      [`/api/documents/${PLAN_DOCUMENT}/versions`]: PLAN_VERSIONS,
    }
    window.fetch = (input, init) =>
      String(input) in answers
        ? Promise.resolve(Response.json(answers[String(input)]))
        : real(input, init)
    return () => {
      window.fetch = real
    }
  }, [])
  return null
}

export default function CitationInteractionPreview() {
  return (
    <div
      data-testid="citation-interaction-preview"
      className="mx-auto flex w-full max-w-4xl flex-col gap-8 p-8"
    >
      <FixtureListings />
      <InProject />
      <OpenOnLoad />
      <SheetOnLoad />
      <Block
        title="Inline markers are citations"
        note="Each [N] is tinted by the provenance family of the source it names — three OIB passages and one binding legal source, distinguishable mid-sentence. Pressing one previews the source under the same number: the document, its authority, its page and the passage itself, and marks the chip it belongs to. A claim carried by two sources is written [2][3] and renders as two pills, not as text."
      >
        <AgentResponse
          content={answer}
          messageId="preview-1"
          citations={citations}
          routingDecision="deep"
          answerConfidence="high"
        />
      </Block>

      <Block
        testId="cited-version-peeks"
        title="A citation of a quoted version, or of a file since replaced"
        note="A passage read from a stored file carries the Fassung it was read from. The peek says nothing while that is still the current one. An older one joins the meta line (‚S. 1 · Fassung v2‘) and a chip in the label row opens the current one (‚v3 ist aktuell ›‘); a quoted draft is marked ‚Entwurf‘. A file a person has since replaced says ‚Ältere Fassung‘ in the meta line, and its chip, ‚Aktuelle Fassung ›‘, opens the file that replaced it; the meta line still names the quoted version and a draft. The title keeps the full width. Add ?sheet=<state> (plain, older, draft, replaced, replaced-older, replaced-draft) for the phone sheet."
      >
        <div className="flex flex-wrap items-start gap-4">
          {PEEK_STATES.map((state) => (
            <StatePeek key={state.key} state={state} />
          ))}
        </div>
      </Block>

      <Block
        title="The same answer, inline variant"
        note="The compact bubble used inside a running thread. Same markers, same chips, same behaviour — a citation must not depend on which shell renders it."
      >
        <AgentResponse
          content={answer}
          messageId="preview-2"
          citations={citations}
          routingDecision="deep"
          variant="inline"
        />
      </Block>
    </div>
  )
}
