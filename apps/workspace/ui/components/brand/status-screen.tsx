import * as React from 'react'

import { Logo } from '@/components/brand/logo'
import { SectionLabel } from '@/components/ui/section-label'
import { cn } from '@/lib/utils'

export interface StatusScreenProps {
  code?: string
  title: string
  description: string
  actions?: React.ReactNode
  art?: React.ReactNode
  detail?: React.ReactNode
  /** Beside the menu, which already says whose app this is, instead of filling the window. */
  inShell?: boolean
}

export function StatusScreen({ code, title, description, actions, art, detail, inShell = false }: StatusScreenProps) {
  return (
    <div className={cn('flex flex-col items-center justify-center bg-background px-6 text-center', inShell ? 'min-h-full py-8' : 'min-h-dvh')}>
      {!inShell && <Logo size="medium" className="mb-8" />}
      {art && <div className="mb-8 flex w-full justify-center">{art}</div>}
      {code && <SectionLabel as="p">{code}</SectionLabel>}
      <h1 className="mt-2 text-xl font-medium text-foreground text-balance">{title}</h1>
      <p className="mt-2 max-w-md text-sm text-muted-foreground text-balance">{description}</p>
      {actions && <div className="mt-6 flex flex-wrap items-center justify-center gap-3">{actions}</div>}
      {detail && <p className="mt-6 font-mono text-xs text-muted-foreground">{detail}</p>}
    </div>
  )
}
