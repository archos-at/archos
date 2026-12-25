'use client'

import type { JSX } from 'react'
import { CircleAlert, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useTranslations } from '@/i18n'
import { pagesCopy } from '@/i18n/namespaces/pages'
import { PRODUCT_NAME } from '@/lib/brand'
import type { PageHold } from '@/lib/pages/page-wire'
import type { PageInBin } from '../hooks/use-page-bin'

const wordsOf = (held: readonly PageHold[], termOf: (term: string) => string, nameOf: (kind: string) => string): string => [...new Set(held.map(({ kind, term }) => (term ? termOf(term) : nameOf(kind))))].join(', ')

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

/** Said quietly where the page is still open while it no longer lies on its shelf. */
export function BinnedNotice({ inBin, mayRestore }: { inBin: PageInBin; mayRestore: boolean }): JSX.Element {
  const t = useTranslations(pagesCopy)
  const { how, by, restore, isRestoring } = inBin
  return (
    <div className="border-base rounded-surface flex flex-wrap items-center gap-x-2.5 gap-y-2 border px-3 py-2 text-sm" role="status" data-testid="page-in-bin">
      <Trash2 className="text-muted-foreground size-4 shrink-0" aria-hidden />
      <p className="min-w-0 flex-1 basis-48">{by && how !== 'absent' ? t(`inBin.${how}`, { name: by }) : t('inBin.absent')}</p>
      {mayRestore && restore && (
        <Button type="button" variant="secondary" size="sm" className="pointer-coarse:min-h-11" disabled={isRestoring} onClick={() => void restore()} data-attr="page-in-bin-restore" data-testid="page-in-bin-restore">
          {t('inBin.restore')}
        </Button>
      )}
    </div>
  )
}
