'use client'

import type { JSX, ReactNode } from 'react'
import Link from 'next/link'
import { FOCUS_RING } from '@/components/ui/focus-ring'
import { documentFilesHref } from '@/features/documents'
import { useTranslations } from '@/i18n'
import { decisionsCopy } from '@/i18n/namespaces/decisions'
import type { DecisionSourceView } from '@/lib/project-decisions/wire'
import { cn } from '@/lib/utils'
import { attachedTo, attachedVersionUrl } from '../lib/attached'
import { useDecisionWords } from '../lib/use-decision-words'
import { DocumentGlyph } from './attach-dialog'

const LINK = cn('rounded-control underline decoration-foreground/25 underline-offset-4 hover:decoration-foreground', FOCUS_RING)

/** What lies with a decision, by name. The name opens what was attached; a document that changed since says so and opens as it is today. */
export function AttachedDocuments({ projectId, sources, elsewhere = false }: { projectId: string; sources: readonly DecisionSourceView[]; /** Opens beside what the person is in the middle of. */ elsewhere?: boolean }): JSX.Element | null {
  const t = useTranslations(decisionsCopy)
  const words = useDecisionWords()
  const attached = attachedTo(sources)
  if (attached.length === 0) return null
  return (
    <ul className="flex min-w-0 flex-col" data-testid="decision-attached">
      {attached.map((source) => {
        const now = words.standsNow(source)
        const today = (text: string): ReactNode =>
          source.documentId ? (
            <Link href={documentFilesHref(projectId, source.documentId)} {...(elsewhere && { target: '_blank', rel: 'noreferrer' })} className={LINK} data-attr="decision-attached-today">
              {text}
            </Link>
          ) : (
            <span className="text-muted-foreground">{text}</span>
          )
        const asAttached = attachedVersionUrl(source)
        const name = source.documentName ?? t(source.state === 'no-access' ? 'attach.noAccess' : 'attach.nameless')
        return (
          <li key={source.id} className="flex min-h-7 min-w-0 items-center gap-2 text-sm pointer-coarse:min-h-11">
            <DocumentGlyph isPage={source.kind === 'page'} />
            <span className="min-w-0 break-words">
              {asAttached ? (
                <a href={asAttached} target="_blank" rel="noreferrer" className={LINK} data-attr="decision-attached-open">
                  {name}
                </a>
              ) : (
                today(name)
              )}
              {now && (
                <span className="text-muted-foreground">
                  {' · '}
                  {asAttached ? today(now) : now}
                </span>
              )}
            </span>
          </li>
        )
      })}
    </ul>
  )
}
