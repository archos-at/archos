'use client'

import type { JSX } from 'react'
import Link from 'next/link'
import { ChevronLeft } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useTranslations } from '@/i18n'
import { intakeStartCopy } from '@/i18n/namespaces/intake-start'
import { projectChatHref } from '../reading/reading-chat-band'

export function StartBar({
  projectId,
  projectName,
  onBack,
  onLeave,
}: {
  projectId: string
  projectName?: string
  onBack?: () => void
  onLeave?: () => void
}): JSX.Element {
  const t = useTranslations(intakeStartCopy)
  return (
    <header
      className="border-border flex h-14 shrink-0 items-center justify-between gap-3 border-b px-4 md:h-16 md:px-8"
      data-testid="setup-start-bar"
    >
      {onBack ? (
        <Button type="button" variant="ghost" size="sm" className="touch-target -ml-2" onClick={onBack} data-attr="setup-start-back">
          <ChevronLeft aria-hidden />
          {t('bar.back')}
        </Button>
      ) : (
        <p className="min-w-0 truncate text-[15px] font-medium">{projectName}</p>
      )}
      {onLeave ? (
        <Button type="button" variant="ghost" size="sm" className="text-muted-foreground touch-target -mr-2 shrink-0" onClick={onLeave} data-attr="setup-start-leave">
          {t('bar.toProject')}
        </Button>
      ) : (
        <Button asChild variant="ghost" size="sm" className="text-muted-foreground touch-target -mr-2 shrink-0" data-attr="setup-start-leave">
          <Link href={projectChatHref(projectId)}>{t('bar.toProject')}</Link>
        </Button>
      )}
    </header>
  )
}
