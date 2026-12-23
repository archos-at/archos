'use client'

import { useMemo, type JSX } from 'react'
import type { Editor } from '@tiptap/core'
import { createParts } from '@ui-sdk/react/primitive'
import { Plus } from 'lucide-react'
import { useTranslations } from '@/i18n'
import { pagesCopy } from '@/i18n/namespaces/pages'
import { cn } from '@/lib/utils'
import { surfaceTables } from '../lib/table-places'
import { tableSurface } from '../lib/table-surface'

const { Root, Border, Row, Column } = createParts(tableSurface, { root: 'div', border: 'div', row: 'button', column: 'button' })

const STRIP = 'group/strip pointer-events-auto absolute flex'
const BAR =
  'bg-desk text-muted-foreground group-hover/strip:bg-selected group-hover/strip:text-foreground rounded-control flex flex-1 items-center justify-center transition-colors duration-(--motion-quick) [&_svg]:size-3'

export function TableSurface({ editor }: { editor: Editor }): JSX.Element {
  const t = useTranslations(pagesCopy)
  const tables = useMemo(() => surfaceTables(editor), [editor])
  return (
    <Root className="pointer-events-none absolute inset-0 z-10 pointer-coarse:hidden" tables={tables}>
      <Border className="group/border pointer-events-auto absolute flex cursor-col-resize touch-none justify-center" data-attr="page-table-resize" data-testid="page-table-border">
        <span className="bg-ring w-0.5 opacity-60 group-data-moving/border:opacity-100" />
      </Border>
      <Column className={cn(STRIP, 'pl-0.5')} aria-label={t('table.addColumn')} title={t('table.addColumn')} data-attr="page-table-change" data-testid="page-table-add-column">
        <span className={BAR}>
          <Plus aria-hidden />
        </span>
      </Column>
      <Row className={cn(STRIP, 'pt-0.5')} aria-label={t('table.addRow')} title={t('table.addRow')} data-attr="page-table-change" data-testid="page-table-add-row">
        <span className={BAR}>
          <Plus aria-hidden />
        </span>
      </Row>
    </Root>
  )
}
