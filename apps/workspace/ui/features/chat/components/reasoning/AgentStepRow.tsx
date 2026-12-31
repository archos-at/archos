'use client'

import type { FC, ReactNode } from 'react'
import { Circle, CircleAlert, CircleCheck, CircleMinus } from 'lucide-react'
import { GlyphSwap } from '@/components/motion/swap'
import { Spinner } from '@/components/ui/spinner'
import { cn } from '@/lib/utils'

export type AgentStepStatus = 'pending' | 'running' | 'ok' | 'error' | 'ended'

const GLYPHS = { pending: Circle, ok: CircleCheck, error: CircleAlert, ended: CircleMinus } as const

export const AgentStepGlyph: FC<{ status: AgentStepStatus }> = ({ status }) => {
  if (status === 'running') return <Spinner size="xs" aria-hidden="true" />
  const Icon = GLYPHS[status]
  return (
    <Icon
      className={cn('size-3.5 shrink-0', status === 'error' ? 'text-error' : 'text-muted-foreground')}
      aria-hidden="true"
    />
  )
}

export const AgentStepRow: FC<{
  status: AgentStepStatus
  label: string
  statusLabel: string
  mono?: boolean
  note?: string
  aside?: ReactNode
  testId?: string
  children?: ReactNode
}> = ({ status, label, statusLabel, mono = false, note, aside, testId, children }) => (
  <li className="flex flex-col gap-1" data-testid={testId} data-status={status}>
    <div className="flex min-h-8 items-center gap-2 text-sm">
      <span className="relative inline-flex shrink-0">
        <GlyphSwap name={status}>
          <AgentStepGlyph status={status} />
        </GlyphSwap>
      </span>
      <span className={cn('text-foreground min-w-0 [overflow-wrap:anywhere]', mono && 'font-mono')}>{label}</span>
      <span className="text-muted-foreground shrink-0 text-xs">
        {statusLabel}
      </span>
      {aside}
    </div>
    {note && <p className="text-muted-foreground line-clamp-2 pl-5.5 text-xs">{note}</p>}
    {children}
  </li>
)
