import type { JSX } from 'react'
import { ChevronDown } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { useTranslations } from '@/i18n'
import { fileServerCopy } from '@/i18n/namespaces/file-server'
import { cn } from '@/lib/utils'

const KEPT = {
  stays: ['setup', 'copies', 'chats', 'logs'],
  goes: ['listings', 'opened', 'runs', 'backups'],
} as const

export function KeptList({ className }: { className?: string }): JSX.Element {
  const t = useTranslations(fileServerCopy)
  return (
    <div className={cn('flex flex-col gap-3 text-pretty', className)} data-testid="file-server-kept-list">
      <p>{t('kept.onServer')}</p>
      {(['stays', 'goes'] as const).map((part) => (
        <div key={part} className="flex flex-col gap-1">
          <p className="text-foreground font-medium">{t(`kept.${part}.title`)}</p>
          <ul className="flex list-disc flex-col gap-1 pl-4">
            {KEPT[part].map((one) => (
              <li key={one}>{t(`kept.${part}.${one}`)}</li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  )
}

export function WhatIsKept({ className }: { className?: string }): JSX.Element {
  const t = useTranslations(fileServerCopy)
  return (
    <Collapsible className={cn('text-meta text-muted-foreground flex flex-col', className)}>
      <CollapsibleTrigger asChild>
        <Button type="button" variant="inline" className="touch-target group self-start" data-attr="file-server-kept" data-testid="file-server-kept">
          {t('kept.title')}
          <ChevronDown className="duration-quick size-3.5 transition-transform group-data-[state=open]:rotate-180 motion-reduce:transition-none" aria-hidden />
        </Button>
      </CollapsibleTrigger>
      <CollapsibleContent>
        <KeptList className="pt-2" />
      </CollapsibleContent>
    </Collapsible>
  )
}
