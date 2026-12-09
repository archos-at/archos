'use client'

import { useEffect, type FC, type ReactNode } from 'react'
import { I18nProvider } from '@/i18n'
import { RevisionCompareCard } from '@/features/cards/components/RevisionCompareCard'
import { useRevisionCompare } from '@/features/documents/components/revision-compare'
import { onRevisionCompareRequest } from '@/lib/documents/compare-request'
import { a1SheetPdf } from '../_fixtures/a1-sheet'

const OLDER_ID = 'dev-compare-older'
const NEWER_ID = 'dev-compare-newer'

if (typeof window !== 'undefined' && process.env.NODE_ENV === 'development') {
  const w = window as unknown as { __revisionCompareCardShim?: boolean }
  if (!w.__revisionCompareCardShim) {
    w.__revisionCompareCardShim = true
    const real = window.fetch.bind(window)
    window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
      const revision = url.endsWith(`/api/documents/${OLDER_ID}/file`)
        ? 'C'
        : url.endsWith(`/api/documents/${NEWER_ID}/file`)
          ? 'D'
          : null
      if (revision) return new Response(a1SheetPdf(revision), { headers: { 'Content-Type': 'application/pdf' } })
      if (url.endsWith('/annotations/recheck')) {
        return Response.json({ olderId: OLDER_ID, olderName: 'EG_Grundriss_Index_C.pdf', newerId: NEWER_ID, marks: [], withheld: false })
      }
      return real(input, init)
    }
  }
}

/** In the order the reader found them: the card leads with what matters and folds the title block. */
const CHANGES = [
  {
    region: [0.765, 0.852, 0.225, 0.135],
    label: 'Plankopf: Index D statt C',
    triage: { kind: 'sheet' as const, sure: 0.96, matters: 0.08 },
  },
  {
    region: [0.415, 0.39, 0.105, 0.16],
    label: 'Treppenkern: Laufbreite 1,10 m statt 1,00 m',
    triage: { kind: 'dimension' as const, sure: 0.9, matters: 0.93 },
  },
]

const Scenario: FC<{ id: string; title: string; children: ReactNode }> = ({ id, title, children }) => (
  <section data-testid={`revision-compare-scenario-${id}`} className="flex flex-col gap-3">
    <h2 className="text-foreground text-sm font-semibold">{title}</h2>
    {children}
  </section>
)

function CompareHost(): ReactNode {
  const { openRevisionCompare, compareElement } = useRevisionCompare()
  useEffect(
    () => onRevisionCompareRequest(({ older, newer, overlays, page }) => openRevisionCompare(older, newer, overlays, { page })),
    [openRevisionCompare],
  )
  return compareElement
}

const Preview: FC = () => (
  <main
    data-testid="revision-compare-card-preview"
    className="text-foreground mx-auto flex w-full max-w-[720px] flex-col gap-10 p-4 sm:p-6"
  >
    <Scenario id="changes" title="Zwei Änderungen">
      <RevisionCompareCard
        olderId={OLDER_ID}
        newerId={NEWER_ID}
        olderName="EG_Grundriss_Index_C.pdf"
        newerName="EG_Grundriss_Index_D.pdf"
        page={1}
        changes={CHANGES}
        summary={CHANGES.map((change) => change.label)}
        eager
      />
    </Scenario>
    <Scenario id="none" title="Ohne Änderungen">
      <RevisionCompareCard
        olderId={OLDER_ID}
        newerId={NEWER_ID}
        olderName="EG_Grundriss_Index_C.pdf"
        newerName="EG_Grundriss_Index_D.pdf"
        page={1}
        changes={[]}
        summary={['keine sichtbare Änderung']}
        eager
      />
    </Scenario>
    <Scenario id="unnamed" title="Ohne Dateinamen: jede Seite öffnet für sich">
      <RevisionCompareCard
        olderId={OLDER_ID}
        newerId={NEWER_ID}
        page={1}
        changes={CHANGES}
        summary={CHANGES.map((change) => change.label)}
        eager
      />
    </Scenario>
    <CompareHost />
  </main>
)

export default function RevisionCompareCardPreviewPage() {
  return (
    <I18nProvider initialLocale="de" fixedLocale>
      <Preview />
    </I18nProvider>
  )
}
