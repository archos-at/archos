import type { JSX } from 'react'
import { CircleAlert, CircleCheck, CircleDashed, CirclePause, type LucideIcon } from 'lucide-react'
import { GlyphSwap } from '@/components/motion/swap'
import { useTranslations } from '@/i18n'
import { connectorsCopy } from '@/i18n/namespaces/connectors'
import type { ConnectorAccountStatus } from '@/lib/connectors/vocabulary'
import type { ConnectorView } from '@/lib/connectors/wire'
import { cn } from '@/lib/utils'

const LOOKS: Record<ConnectorAccountStatus | 'paused', { icon: LucideIcon; tone?: string }> = {
  signed_in: { icon: CircleCheck, tone: 'text-success' },
  signed_out: { icon: CircleDashed },
  expired: { icon: CircleAlert, tone: 'text-warning' },
  paused: { icon: CirclePause },
}

export function ConnectorStatus({ connector, className }: { connector: ConnectorView; className?: string }): JSX.Element {
  const t = useTranslations(connectorsCopy)
  const status = connector.paused ? 'paused' : connector.status
  const { icon: Icon, tone } = LOOKS[status]
  return (
    <span className={cn('text-meta text-muted-foreground inline-flex items-center gap-1', className)} data-status={status}>
      <GlyphSwap name={status}>
        <Icon className={cn('size-3.5 shrink-0', tone)} aria-hidden />
      </GlyphSwap>
      {t(`status.${status}`)}
    </span>
  )
}
