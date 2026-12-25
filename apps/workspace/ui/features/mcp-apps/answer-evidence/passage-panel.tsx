'use client'

import { useEffect, useState } from 'react'
import { Copy, ExternalLink } from 'lucide-react'
import { ReceiptGlyph, ReceiptWord } from '@/components/motion/swap'
import { Button } from '@/components/ui/button'
import { useTranslations } from '@/i18n'
import { mcpAppsCopy } from '@/i18n/namespaces/mcp-apps'
import type { QuoteVerdict } from '@/lib/passage-check/wire'
import type { PageRegion } from '@/shared/page-region'
import { AskAbout } from '../host/ask-about'
import { callTool } from '../host/call-tool'
import type { HostApp } from '../host/host-app'
import { PageExcerpt, type PageBox } from '../host/page-excerpt'
import { usePagePicture } from '../host/page-pictures'
import { evidenceOfResult, placeOf, type EvidenceSource } from './evidence-of-result'

const LONG_SIDE = 2000
const PAGE_FRAME = 16 / 9
const TOP_OF_THE_PAGE: PageBox = { x: 0, y: 0, w: 1, h: 0.4 }

interface Found {
  verdict?: QuoteVerdict
  page?: number
  regions?: PageRegion[]
}

const boxesOf = (regions: readonly PageRegion[]): PageBox[] => regions.map(({ box: [x0, y0, x1, y1] }) => ({ x: x0, y: y0, w: x1 - x0, h: y1 - y0 }))

function around(boxes: readonly PageBox[]): PageBox {
  const x = Math.min(...boxes.map((box) => box.x))
  const y = Math.min(...boxes.map((box) => box.y))
  return { x, y, w: Math.max(...boxes.map((box) => box.x + box.w)) - x, h: Math.max(...boxes.map((box) => box.y + box.h)) - y }
}

/** Where the quote stands: from the answer itself, or looked up in the document when the answer names no place on the page. */
function useFound(app: HostApp, source: EvidenceSource): Found | null {
  const { storedDocumentId, quote, page, regions, verdict } = source
  const known = Boolean(regions?.length || verdict || !storedDocumentId || !quote)
  const key = known ? null : JSON.stringify([storedDocumentId, page, quote])
  const [read, setRead] = useState<{ key: string; found: Found } | null>(null)
  useEffect(() => {
    if (!key) return
    const [documentId, onPage, words] = JSON.parse(key) as [string, number | null, string]
    let current = true
    void callTool(app, 'answer-evidence-place', { quotes: [{ documentId, ...(onPage !== null && { page: onPage }), quote: words.slice(0, 2_000) }] })
      .then((result) => evidenceOfResult(result)?.answer?.sources?.[0] ?? {}, () => ({}))
      .then((found: Found) => current && setRead({ key, found: { page: found.page, regions: found.regions } }))
    return () => {
      current = false
    }
  }, [app, key])
  if (known) return { verdict, page, regions }
  return read?.key === key ? { ...read.found, page: read.found.page ?? page } : null
}

/** The words a sentence rests on: the passage marked on its page, and the same words to read and to take along. */
export function PassagePanel({ app, source, question }: { app: HostApp; source: EvidenceSource; question: string | null }) {
  const t = useTranslations(mcpAppsCopy)
  const found = useFound(app, source)
  const page = found?.page ?? source.page
  const { storedDocumentId, quote, url } = source
  const picture = usePagePicture(app, 'answer-evidence-page', storedDocumentId ? { id: storedDocumentId, page: page ?? 1 } : null, LONG_SIDE)
  const marks = boxesOf(found?.regions ?? [])
  const place = placeOf({ ...source, page }, t)
  const verdict = found?.verdict
  const wrong = verdict === 'absent' || verdict === 'no-document'
  const cited = [source.name, place].filter(Boolean).join(', ')
  const quoted = quote && t('answerEvidence.quoted', { quote })
  return (
    <section aria-label={source.name} data-testid="answer-evidence-passage" className="bg-desk rounded-surface animate-in fade-in flex flex-col gap-3 p-3 duration-base motion-reduce:animate-none">
      {picture.state !== 'missing' && verdict !== 'absent' && (
        <PageExcerpt
          src={picture.state === 'drawn' && found ? picture.src : null}
          box={marks.length > 0 ? around(marks) : TOP_OF_THE_PAGE}
          marks={marks}
          frame={PAGE_FRAME}
          label={t('answerEvidence.pageOf', { name: source.name })}
          className="w-full [--passage-tint:var(--source-project)]"
        />
      )}
      <div className="flex flex-col gap-1 px-1">
        {verdict && verdict !== 'verbatim' && (
          <p className={wrong ? 'text-error text-sm font-medium' : 'text-muted-foreground text-sm'} data-testid="answer-evidence-verdict">
            {t(`answerEvidence.verdict.${verdict}`)}
          </p>
        )}
        {quote ? (
          <blockquote className="text-[15px] leading-relaxed text-pretty whitespace-pre-line">{quoted}</blockquote>
        ) : (
          picture.state === 'missing' && <p className="text-muted-foreground text-sm">{t('answerEvidence.notQuoted')}</p>
        )}
        <p className="text-muted-foreground text-xs">
          {cited}
          {source.binding && <span className="block">{source.binding}</span>}
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        {wrong ? (
          <AskAbout app={app} label={t('answerEvidence.settle')} question={t('answerEvidence.askCorrect', { place: cited, quote: quote ?? '' })} />
        ) : (
          <>
            <AskAbout app={app} question={[t('answerEvidence.askAbout', { place: cited }), quoted, question && t('answerEvidence.askedFirst', { question })].filter(Boolean).join('\n\n')} />
            <CopyCitation text={[quoted, source.citation ?? cited].filter(Boolean).join('\n')} />
          </>
        )}
        {url && (
          <Button variant="secondary" size="sm" data-testid="answer-evidence-passage-open" onClick={() => void app.openLink({ url })}>
            {t('answerEvidence.openPlace')}
            <ExternalLink aria-hidden />
          </Button>
        )}
      </div>
    </section>
  )
}

/** A sandboxed frame has no clipboard permission of its own, so the older copy command stands behind it. */
async function copied(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    const area = document.createElement('textarea')
    area.value = text
    area.className = 'sr-only'
    document.body.append(area)
    area.select()
    const done = document.execCommand('copy')
    area.remove()
    return done
  }
}

function CopyCitation({ text }: { text: string }) {
  const t = useTranslations(mcpAppsCopy)
  const [taken, setTaken] = useState<string | null>(null)
  const done = taken === text
  return (
    <Button variant="secondary" size="sm" data-testid="answer-evidence-copy" onClick={() => void copied(text).then((ok) => ok && setTaken(text))}>
      <ReceiptGlyph done={done}>
        <Copy aria-hidden />
      </ReceiptGlyph>
      <ReceiptWord done={done} word={t('answerEvidence.copy')} doneWord={t('answerEvidence.copied')} />
    </Button>
  )
}
