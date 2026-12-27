'use client'

import type { JSX } from 'react'
import { NotebookText } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useTranslations } from '@/i18n'
import { pagesCopy } from '@/i18n/namespaces/pages'
import type { NewPage } from '@/hooks/use-new-page-offer'

export function NewPageButton({ newPage, attr }: { newPage: NewPage; attr: string }): JSX.Element {
  const t = useTranslations(pagesCopy)
  return (
    <Button type="button" variant="secondary" loading={newPage.creating} onClick={() => void newPage.create()} className="shrink-0" data-attr={attr} data-testid={attr}>
      <NotebookText aria-hidden />
      {t('create')}
    </Button>
  )
}
