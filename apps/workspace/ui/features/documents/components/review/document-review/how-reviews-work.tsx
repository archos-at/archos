'use client'

import type { JSX } from 'react'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { useTranslations } from '@/i18n'
import { useBackCloses } from '@/hooks/use-back-closes'
import { filesCopy } from '@/i18n/namespaces/files'
import { PRODUCT_NAME } from '@/lib/brand'

const PARTS = ['balls', 'pins', 'done', 'changes', 'guests'] as const

/** "How reviews work", from the key: the rules of a review in five short parts. */
export function HowReviewsWork({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }): JSX.Element {
  const t = useTranslations(filesCopy)
  useBackCloses(open, () => onOpenChange(false))
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg" data-testid="how-reviews-work">
        <DialogHeader>
          <DialogTitle>{t('review.how.title')}</DialogTitle>
          <DialogDescription>{t('review.how.lead')}</DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-4">
          {PARTS.map((part) => (
            <section key={part}>
              <h3 className="text-name">{t(`review.how.${part}.title`)}</h3>
              <p className="text-muted-foreground mt-1 text-sm">{t(`review.how.${part}.body`, { product: PRODUCT_NAME })}</p>
            </section>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  )
}
