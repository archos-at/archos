'use client'

import { FOCUS_RING } from '@/components/ui/focus-ring'
import { SourceSignalLabel } from '@/features/layout/components/SourceSignalChip'
import { useTranslations } from '@/i18n'
import { mcpAppsCopy } from '@/i18n/namespaces/mcp-apps'
import { KIND_TO_SIGNAL } from '@/lib/source-kinds'
import { cn } from '@/lib/utils'
import type { HostApp } from '../host/host-app'
import { usePagePicture } from '../host/page-pictures'
import type { EvidenceSource } from './evidence-of-result'

const LONG_SIDE = 1000

/** A cited page as the sheet it is. A source without a page to draw shows the place it is cited at. */
export function SourceSheet({ app, source, number }: { app: HostApp; source: EvidenceSource; number: number }) {
  const t = useTranslations(mcpAppsCopy)
  const { storedDocumentId, page, clause, kind } = source
  const picture = usePagePicture(app, 'answer-evidence-page', storedDocumentId ? { id: storedDocumentId, page: page ?? 1 } : null, LONG_SIDE)
  const place = [clause, page !== undefined && t('answerEvidence.page', { page })].filter(Boolean).join(', ')
  return (
    <li>
      <button
        type="button"
        data-testid="answer-evidence-source-open"
        onClick={() => void app.openLink({ url: source.url })}
        className={cn('group rounded-surface flex w-full flex-col gap-2.5 text-left', FOCUS_RING)}
      >
        <span className="bg-desk rounded-surface group-hover:bg-pressed relative flex aspect-[4/3] w-full items-center justify-center overflow-hidden p-3 transition-colors duration-quick">
          {picture.state === 'drawn' ? (
            // eslint-disable-next-line @next/next/no-img-element -- a data URL in a host's frame; there is no image optimizer there
            <img src={picture.src} alt="" className="animate-in fade-in rounded-inline max-h-full max-w-full bg-white shadow-md transition-transform duration-base ease-out group-hover:-translate-y-0.5 motion-reduce:animate-none motion-reduce:transition-none" />
          ) : (
            <span
              className={cn(
                'rounded-inline text-paper-ink flex aspect-[1/1.414] h-full flex-col justify-between bg-white p-2 shadow-md transition-transform duration-base ease-out group-hover:-translate-y-0.5 motion-reduce:transition-none',
                picture.state === 'loading' && 'animate-skeleton-shimmer motion-reduce:animate-none',
              )}
              aria-hidden
            >
              <span className="text-xs leading-tight font-medium break-words">{clause}</span>
              <span className="flex flex-col gap-1">
                {['w-full', 'w-11/12', 'w-full', 'w-3/5'].map((width, line) => (
                  <span key={line} className={cn('bg-paper-ink/12 h-0.5', width)} />
                ))}
              </span>
            </span>
          )}
          <span className="bg-paper-ink text-paper-ink-foreground absolute top-2 left-2 flex h-5 min-w-5 items-center justify-center rounded-full px-1 text-[11px] font-semibold tabular-nums">{number}</span>
        </span>
        <span className="flex min-w-0 flex-col gap-0.5 text-sm">
          <span className="font-medium break-words">{source.name}</span>
          {place && <span className="text-muted-foreground text-xs">{place}</span>}
          {source.binding && <span className="text-muted-foreground text-xs">{source.binding}</span>}
          {kind && <SourceSignalLabel signal={KIND_TO_SIGNAL[kind]}>{t(`answerEvidence.kind.${kind}`)}</SourceSignalLabel>}
        </span>
      </button>
    </li>
  )
}
