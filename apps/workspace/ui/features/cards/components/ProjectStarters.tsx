'use client'

import { useEffect, type JSX } from 'react'
import { useRouter } from 'next/navigation'
import { Button } from '@/components/ui/button'
import { useChatStore } from '@/features/chat/store'
import { useTranslations } from '@/i18n'
import { chatCopy } from '@/i18n/namespaces/chat'
import { STARTER_COUNT, type ProjectStarters as Starters } from '@/lib/projects/project-starters-types'

const REFRESH_WHILE_READING_MS = 8000
let refreshedAt = 0

/** Mounted once per layout, desktop and phone; one of them asks. */
function useRefreshWhile(waiting: boolean): void {
  const router = useRouter()
  useEffect(() => {
    if (!waiting) return
    const timer = setInterval(() => {
      if (document.visibilityState !== 'visible' || Date.now() - refreshedAt < REFRESH_WHILE_READING_MS / 2) return
      refreshedAt = Date.now()
      router.refresh()
    }, REFRESH_WHILE_READING_MS)
    return () => clearInterval(timer)
  }, [waiting, router])
}

export function ProjectStarters({ starters, reading }: Starters): JSX.Element {
  const t = useTranslations(chatCopy, 'projectStarters')
  const setComposerPrefill = useChatStore((state) => state.setComposerPrefill)
  useRefreshWhile(reading && starters.length < STARTER_COUNT)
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
