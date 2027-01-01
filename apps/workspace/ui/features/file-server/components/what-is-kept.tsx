import type { JSX } from 'react'
import { Button } from '@/components/ui/button'
import { useTranslations } from '@/i18n'
import { fileServerCopy } from '@/i18n/namespaces/file-server'
import { cn } from '@/lib/utils'

const STAYS = ['copies', 'chats', 'logs', 'setup'] as const

export function KeptList({ className }: { className?: string }): JSX.Element {
  const t = useTranslations(fileServerCopy)
  return (
    <div className={cn('flex flex-col gap-3 text-pretty', className)} data-testid="file-server-kept-list">
      <ul className="flex list-disc flex-col gap-1 pl-4">
        {STAYS.map((one) => (
          <li key={one}>{t(`kept.stays.${one}`)}</li>
        ))}
      </ul>
      <p>{t('kept.goes')}</p>
      <Button asChild variant="inline" className="touch-target self-start" data-attr="file-server-kept-where">
        <a href="/legal/subprocessors" target="_blank" rel="noreferrer">
          {t('kept.where')}
        </a>
      </Button>
    </div>
  )
}
