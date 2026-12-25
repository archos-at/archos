'use client'

import type { JSX } from 'react'
import { ClampedText as Clamped } from '@/components/ui/clamped-text'
import { useTranslations } from '@/i18n'
import { chatCopy } from '@/i18n/namespaces/chat'
import { cn } from '@/lib/utils'

export function ClampedText({
  children,
  lines = 2,
  className,
}: {
  children: string
  lines?: 1 | 2 | 3
  className?: string
}): JSX.Element {
  const t = useTranslations(chatCopy)
  return (
    <Clamped
      lines={lines}
      className={cn('break-words', className)}
      moreLabel={t('cards.clamp.more')}
      lessLabel={t('cards.clamp.less')}
    >
      {children}
    </Clamped>
  )
}
