'use client'

import type { JSX } from 'react'
import { FollowUpChips } from './FollowUpChips'
import { useTranslations } from '@/i18n'
import { chatCopy } from '@/i18n/namespaces/chat'
import type { Starter } from '@/lib/projects/first-findings-types'

export function ProjectStarters({ starters }: { starters: readonly Starter[] }): JSX.Element | null {
  const t = useTranslations(chatCopy, 'firstFindings.starters')
  return (
    <FollowUpChips
      className="col-span-full"
      label={t('label')}
      items={starters.map(({ kind, documentName }) => ({ question: t(kind, { document: documentName }) }))}
    />
  )
}
