'use client'

import { useState, type JSX } from 'react'
import { CircleAlert, Sparkles } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useTranslations } from '@/i18n'
import { pagesCopy } from '@/i18n/namespaces/pages'
import { PRODUCT_NAME } from '@/lib/brand'
import type { PageHold } from '@/lib/pages/page-wire'
import type { PageWriting } from '../hooks/use-page-writing'

const wordsOf = (held: readonly PageHold[], termOf: (term: string) => string, nameOf: (kind: string) => string): string => [...new Set(held.map(({ kind, term }) => (term ? termOf(term) : nameOf(kind))))].join(', ')

export function AgentEditBar({ isWholePage, onDecide }: { isWholePage: boolean; onDecide: PageWriting['decide'] }): JSX.Element {
  const t = useTranslations(pagesCopy)
  const [state, setState] = useState<'open' | 'busy' | 'failed'>('open')
  const decide = (keep: boolean): void => {
    setState('busy')
    onDecide(keep).then(
      () => setState('open'),
      () => setState('failed')
    )
  }
  return (
    <div className="bg-popover rounded-surface contrast-more:border-foreground/40 sticky top-3 z-20 flex flex-wrap items-center gap-x-3 gap-y-1 py-1.5 pr-1.5 pl-3 text-sm shadow-md contrast-more:border" role="status" data-testid="page-agent-edit">
      <Sparkles className="text-muted-foreground size-4 shrink-0" aria-hidden />
      <span className="min-w-0 flex-1">{state === 'failed' ? t('agentEdit.failed') : t(isWholePage ? 'agentEdit.written' : 'agentEdit.title', { productName: PRODUCT_NAME })}</span>
      <span className="ml-auto flex gap-1.5">
        <Button type="button" variant="ghost" size="sm" disabled={state === 'busy'} data-attr="page-agent-undo" data-testid="page-agent-undo" onClick={() => decide(false)}>
          {t('agentEdit.undo')}
        </Button>
        <Button type="button" size="sm" disabled={state === 'busy'} data-attr="page-agent-keep" data-testid="page-agent-keep" onClick={() => decide(true)}>
          {t('agentEdit.keep')}
        </Button>
      </span>
    </div>
  )
}

export function HeldNotice({ held }: { held: readonly PageHold[] }): JSX.Element {
  const t = useTranslations(pagesCopy)
  const nameOf = (kind: string): string => (['iban', 'at_svnr', 'credit_card', 'de_svnr', 'de_tax_id'].includes(kind) ? t(`held.kinds.${kind as 'iban'}`) : t('held.kinds.term'))
  return (
    <div className="border-base rounded-surface flex gap-2.5 border px-3 py-2.5 text-sm" role="status" data-testid="page-held">
      <CircleAlert className="text-warning mt-0.5 size-4 shrink-0" aria-hidden />
      <div>
        <p className="font-medium">{t('held.title')}</p>
        <p className="text-muted-foreground mt-0.5">{t('held.body', { terms: wordsOf(held, (term) => t('held.quoted', { term }), nameOf), productName: PRODUCT_NAME })}</p>
      </div>
    </div>
  )
}
