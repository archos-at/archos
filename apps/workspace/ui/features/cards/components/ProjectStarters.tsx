'use client'

import { useEffect, type JSX } from 'react'
import { useRouter } from 'next/navigation'
import { Button } from '@/components/ui/button'
import { useChatStore } from '@/features/chat/store'
import { useTranslations } from '@/i18n'
import { chatCopy } from '@/i18n/namespaces/chat'
import { READING_ENDS_WITHIN_MS, type Starter } from '@/lib/projects/project-starters-types'

const REFRESH_WHILE_READING_MS = 8000
const GIVE_UP_AFTER_MS = READING_ENDS_WITHIN_MS + 2 * REFRESH_WHILE_READING_MS
let refreshedAt = 0

/** Mounted once per layout, desktop and phone; one of them asks. */
function useRefreshWhile(waiting: boolean): void {
  const router = useRouter()
  useEffect(() => {
    if (!waiting) return
    const since = Date.now()
    const timer = setInterval(() => {
      if (Date.now() - since > GIVE_UP_AFTER_MS) return clearInterval(timer)
      if (document.visibilityState !== 'visible' || Date.now() - refreshedAt < REFRESH_WHILE_READING_MS / 2) return
      refreshedAt = Date.now()
      router.refresh()
    }, REFRESH_WHILE_READING_MS)
    return () => clearInterval(timer)
  }, [waiting, router])
}

export function ProjectStarters({ starters }: { starters: readonly Starter[] }): JSX.Element {
  const t = useTranslations(chatCopy, 'projectStarters')
  const setComposerPrefill = useChatStore((state) => state.setComposerPrefill)
  useRefreshWhile(starters.length === 0)
  if (starters.length === 0) {
    return (
      <p role="status" className="text-muted-foreground text-center text-[13px]" data-testid="project-starters-reading">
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
