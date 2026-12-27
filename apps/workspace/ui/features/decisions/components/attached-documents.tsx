'use client'

import { useState, type JSX } from 'react'
import Link from 'next/link'
import { X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { FOCUS_RING } from '@/components/ui/focus-ring'
import { WhileOpen } from '@/components/ui/while-open'
import { documentFilesHref, withBack } from '@/features/documents'
import { useTranslations } from '@/i18n'
import { decisionsCopy } from '@/i18n/namespaces/decisions'
import type { DecisionSourceView } from '@/lib/project-decisions/view'
import { cn } from '@/lib/utils'
import { attachedTo, attachedVersionUrl } from '../lib/attached'
import { useDecisionWords } from '../lib/use-decision-words'
import { DocumentGlyph } from './attach-dialog'
import { PageAsAttached } from './page-as-attached'

const LINK = cn('rounded-control underline decoration-foreground/25 underline-offset-4 hover:decoration-foreground', FOCUS_RING)

/** What lies with a decision. One that changed since offers both: as it was attached, and as it is today. */
export function AttachedDocuments({ projectId, sources, back, onTakeOff }: { projectId: string; sources: readonly DecisionSourceView[]; /** Where closing the document leads. Null: it opens beside what the person is in the middle of. */ back: string | null; onTakeOff?: (source: DecisionSourceView) => void }): JSX.Element | null {
  const t = useTranslations(decisionsCopy)
  const words = useDecisionWords()
  const [page, setPage] = useState<{ name: string; url: string } | null>(null)
  const attached = attachedTo(sources)
  if (attached.length === 0) return null
  const today = (documentId: string, text: string): JSX.Element => (
    <Link href={withBack(documentFilesHref(projectId, documentId), back)} {...(back === null && { target: '_blank', rel: 'noreferrer' })} className={LINK} data-attr="decision-attached-today">
      {text}
    </Link>
  )
  const before = (url: string, name: string, isPage: boolean): JSX.Element =>
    isPage ? (
      <button type="button" className={LINK} onClick={() => setPage({ name, url })} data-attr="decision-attached-page" data-testid="decision-attached-page">
        {t('attach.asAttached')}
      </button>
    ) : (
      <a href={url} target="_blank" rel="noreferrer" className={LINK} data-attr="decision-attached-open">
        {t('attach.asAttached')}
      </a>
    )
  return (
    <>
      <ul className="flex min-w-0 flex-col" data-testid="decision-attached">
        {attached.map((source) => {
          const { id, documentId, kind } = source
          const now = words.standsNow(source)
          const url = attachedVersionUrl(source)
          const name = source.documentName ?? t(source.state === 'no-access' ? 'attach.noAccess' : 'attach.nameless')
          return (
            <li key={id} className="flex min-h-7 min-w-0 items-center gap-2 text-sm pointer-coarse:min-h-11">
              <DocumentGlyph isPage={kind === 'page'} />
              <span className="min-w-0 break-words">
                {documentId && !url ? today(documentId, name) : <span className={cn(!documentId && 'text-muted-foreground')}>{name}</span>}
                <span className="text-muted-foreground">
                  {url && [' · ', <span key="before">{before(url, name, kind === 'page')}</span>]}
                  {now && [' · ', <span key="now">{documentId && url ? today(documentId, now) : now}</span>]}
                </span>
              </span>
              {onTakeOff && source.mayTakeOff && (
                <Button type="button" variant="ghost" size="icon" className="text-muted-foreground -my-1 -ml-1 shrink-0" aria-label={t('menu.takeOff', { name })} onClick={() => onTakeOff(source)} data-attr="decision-page-take-off" data-testid="decision-page-take-off">
                  <X aria-hidden />
                </Button>
              )}
            </li>
          )
        })}
      </ul>
      <WhileOpen value={page}>{(shown, open) => <PageAsAttached {...shown} open={open} onClose={() => setPage(null)} />}</WhileOpen>
    </>
  )
}
