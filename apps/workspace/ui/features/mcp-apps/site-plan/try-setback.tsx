'use client'

import { Minus, Plus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useLocale, useTranslations } from '@/i18n'
import { mcpAppsCopy } from '@/i18n/namespaces/mcp-apps'
import { metresOf } from './figures'

const STEP_M = 0.5
const MOST_M = 100

/** The person's own trial of a setback on every side. The figure is theirs: no rule is read here. */
export function TrySetback({ metres, busy, onTry }: { metres: number | null; busy: boolean; onTry: (metres: number) => void }) {
  const t = useTranslations(mcpAppsCopy)
  const { locale } = useLocale()
  const now = metres ?? 0
  const step = (by: number) => onTry(Math.min(MOST_M, Math.max(0, Math.round((now + by) / STEP_M) * STEP_M)))
  return (
    <div role="group" aria-label={t('sitePlan.setback')} className="bg-desk rounded-surface flex items-center justify-between gap-3 p-3" data-testid="site-setback">
      <span className="flex min-w-0 flex-col text-sm">
        <span className="font-medium">{t('sitePlan.setback')}</span>
        <span className="text-muted-foreground text-xs">{t('sitePlan.setbackNote')}</span>
      </span>
      <span className="flex shrink-0 items-center gap-1">
        <Button variant="secondary" size="icon" data-testid="site-setback-less" aria-label={t('sitePlan.less')} disabled={now === 0} onClick={() => step(-STEP_M)}>
          <Minus aria-hidden />
        </Button>
        <output aria-live="polite" aria-busy={busy} className="w-18 text-center text-sm font-medium tabular-nums">
          {metresOf(now, locale)}
        </output>
        <Button variant="secondary" size="icon" data-testid="site-setback-more" aria-label={t('sitePlan.more')} disabled={now >= MOST_M} onClick={() => step(STEP_M)}>
          <Plus aria-hidden />
        </Button>
      </span>
    </div>
  )
}
