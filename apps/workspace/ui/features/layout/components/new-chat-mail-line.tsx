'use client'

import type { JSX } from 'react'
import { Mail } from 'lucide-react'
import { LauncherLink } from '@/components/ui/launcher'
import { useInboundMailWaitingShown } from '@/hooks/use-inbound-mail-waiting'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import { inboundMailPaths } from '@/lib/inbound-mail/paths'

export function NewChatMailLine({ projectId }: { projectId: string | null }): JSX.Element | null {
  const t = useTranslations(filesCopy)
  const waiting = useInboundMailWaitingShown(projectId)
  const count = waiting.count ?? 0
  if (!projectId || count === 0) return null
  return (
    <LauncherLink href={inboundMailPaths(projectId).list({ status: 'waiting', outcome: null })} icon={Mail} data-attr="chat-launcher-mails" data-testid="new-chat-mail-line">
      {waiting.more ? t('inboundMail.waitingLineMore', { count }) : t('inboundMail.waitingLine', { count })}
    </LauncherLink>
  )
}
