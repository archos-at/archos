'use client'

import type { JSX } from 'react'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import { useAwaitsPage } from '../../hooks/use-page-trail'

/** Answers a tapped link at once, while the page it leads to is still on its way. */
export function OpeningLine(): JSX.Element {
  const t = useTranslations(filesCopy)
  const awaits = useAwaitsPage()
  return (
    <div role="status" className="relative z-10 h-0" data-testid="document-view-opening">
      {awaits && (
        <>
          <span className="sr-only">{t('preview.view.opening')}</span>
          <span aria-hidden className="bg-primary/15 animate-in fade-in-0 fill-mode-backwards pointer-events-none absolute inset-x-0 top-0 h-0.5 overflow-hidden delay-150">
            <span className="animate-progress-sweep bg-primary block h-full w-1/3 rounded-full motion-reduce:w-full motion-reduce:animate-none motion-reduce:opacity-60" />
          </span>
        </>
      )}
    </div>
  )
}
