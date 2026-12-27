'use client'

import { useCallback, useEffect, useMemo, type JSX } from 'react'
import { useRouter } from 'next/navigation'
import { Button } from '@/components/ui/button'
import { useChatStore } from '@/features/chat/store'
import { useShelfLive } from '@/features/realtime/use-shelf-live'
import { useTranslations } from '@/i18n'
import { chatCopy } from '@/i18n/namespaces/chat'
import type { LiveShelf } from '@/lib/documents/shelf-live-events'
import { READING_ENDS_WITHIN_MS, type Starter } from '@/lib/projects/project-starters-types'

const FALLBACK_POLL_MS = 30_000
const GIVE_UP_AFTER_MS = READING_ENDS_WITHIN_MS + FALLBACK_POLL_MS
const SAME_MOMENT_MS = 50
let asking: ReturnType<typeof setTimeout> | undefined

/** Mounted once per layout, desktop and phone; what both hear at the same moment is asked for once. */
function useRefreshOnNews(projectId: string, waiting: boolean): void {
  const router = useRouter()
  const shelf = useMemo<LiveShelf>(() => ({ kind: 'project', projectId }), [projectId])
  const ask = useCallback(() => {
    clearTimeout(asking)
    asking = setTimeout(() => router.refresh(), SAME_MOMENT_MS)
  }, [router])
  useShelfLive(shelf, ask, { enabled: waiting, jitterMs: 0 })
  useEffect(() => {
    if (!waiting) return
    const since = Date.now()
    const timer = setInterval(() => {
      if (Date.now() - since > GIVE_UP_AFTER_MS) return clearInterval(timer)
      if (document.visibilityState === 'visible') ask()
    }, FALLBACK_POLL_MS)
    return () => clearInterval(timer)
  }, [waiting, ask])
}

export function ProjectStarters({ projectId, starters }: { projectId: string; starters: readonly Starter[] }): JSX.Element {
  const t = useTranslations(chatCopy, 'projectStarters')
  const setComposerPrefill = useChatStore((state) => state.setComposerPrefill)
  useRefreshOnNews(projectId, starters.length === 0)
  if (starters.length === 0) {
    return (
      <p role="status" className="text-muted-foreground text-balance text-center text-[13px]" data-testid="project-starters-reading">
        {t('reading')}
      </p>
    )
  }
  return (
    <div role="group" aria-label={t('label')} className="flex flex-wrap justify-center gap-2" data-testid="project-starters">
      {starters.map(({ kind, documentName }) => {
        const question = t(`questions.${kind}`, { document: documentName })
        return (
          <Button
            key={`${kind}-${documentName}`}
            type="button"
            variant="secondary"
            size="sm"
            className="max-w-full sm:max-w-80"
            title={question}
            onClick={() => setComposerPrefill(question)}
            data-attr="project-starter-ask"
          >
            <span className="truncate">{t(`short.${kind}`, { document: documentName })}</span>
          </Button>
        )
      })}
    </div>
  )
}
