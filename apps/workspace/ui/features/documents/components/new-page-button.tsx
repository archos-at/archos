'use client'

import type { JSX } from 'react'
import { NotebookText } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useTranslations } from '@/i18n'
import { pagesCopy } from '@/i18n/namespaces/pages'
import { cn } from '@/lib/utils'
import type { NewPage } from '@/hooks/use-new-page-offer'

export function NewPageButton({
  newPage,
  attr,
  size = 'sm',
  glyphOnly = false,
}: {
  newPage: NewPage
  attr: string
  size?: 'sm' | 'default'
  glyphOnly?: boolean
}): JSX.Element {
  const t = useTranslations(pagesCopy)
  return (
    <Button
      type="button"
      variant="secondary"
      size={size}
      loading={newPage.creating}
      onClick={() => void newPage.create()}
      title={glyphOnly ? t('create') : undefined}
      className={cn('shrink-0', glyphOnly && 'px-2.5')}
      data-attr={attr}
      data-testid={attr}
    >
      <NotebookText aria-hidden />
      <span className={cn(glyphOnly && 'sr-only')}>{t('create')}</span>
    </Button>
  )
}
