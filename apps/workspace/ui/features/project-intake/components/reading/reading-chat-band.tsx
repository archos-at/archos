'use client'

import type { JSX } from 'react'
import Link from 'next/link'
import { NoNeedToWait } from '@/components/ui/file-figure'
import { useTranslations } from '@/i18n'
import { intakeReadingStepCopy } from '@/i18n/namespaces/intake-reading-step'

export const projectChatHref = (projectId: string): string => `/app/projects/${encodeURIComponent(projectId)}/chat`

export type BandKind = 'reading' | 'readingMany' | 'ready' | 'failed' | 'waiting'

/** While it reads, „Im Hintergrund weiter“ is the one way to the chat. */
const BACKGROUND_KINDS = new Set<BandKind>(['reading', 'readingMany'])

export function ReadingChatBand({ projectId, kind }: { projectId: string; kind: BandKind }): JSX.Element {
  const t = useTranslations(intakeReadingStepCopy)
  return (
    <div role="status" data-testid="reading-band">
      <NoNeedToWait title={t(`band.${kind}.title`)}>
        {t(`band.${kind}.body`)}
        {!BACKGROUND_KINDS.has(kind) && (
          <>
            {' '}
            <Link
              href={projectChatHref(projectId)}
              aria-label={t('chat.aria')}
              data-testid="reading-ask-chat"
              className="text-foreground touch-target underline underline-offset-4"
            >
              {t('chat.label')}
            </Link>
          </>
        )}
      </NoNeedToWait>
    </div>
  )
}
