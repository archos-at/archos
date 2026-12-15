'use client'

import { useState, type JSX } from 'react'
import { Shrink } from 'lucide-react'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { useLocale, useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import { knowledgeCopy } from '@/i18n/namespaces/knowledge'
import { entriesAt } from '../../lib/file-view-menu'
import { focusBack } from '../../lib/menu-focus'
import { measuredValue } from '../review/measure/measured-note'
import { menuFactsAt, type SheetMenuHost } from '../review/review-page-layer/sheet-menu'
import { SheetMenuLines } from '../review/review-page-layer/sheet-menu-lines'
import type { DocumentViewState } from './use-document-view-state'

export interface DeskSpot {
  x: number
  y: number
  fit: () => void
}

/** A right-click on the desk beside the pages: Einpassen, or what the tool in hand allows there, then the file's own actions. */
export function DeskMenu({ at, state, host, onClose }: { at: DeskSpot; state: DocumentViewState; host: SheetMenuHost; onClose: () => void }): JSX.Element | null {
  const t = useTranslations(filesCopy)
  const viewer = useTranslations(knowledgeCopy)
  const { locale } = useLocale()
  const { review, viewPage } = state
  const [before] = useState(() => document.activeElement)
  if (!host.view) return null
  const measured = measuredValue(review.tape, t, locale)
  const lines = entriesAt(host.view.state, 'background', { ...menuFactsAt(review, host, null, null, viewPage, measured), asNote: false })
  return (
    <DropdownMenu open onOpenChange={(open) => !open && onClose()} modal={false}>
      <DropdownMenuTrigger asChild>
        <span aria-hidden className="pointer-events-none absolute size-px" style={{ left: at.x, top: at.y }} />
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="start"
        side="bottom"
        sideOffset={2}
        className="w-72"
        data-testid="desk-menu"
        onCloseAutoFocus={focusBack(before)}
        onKeyDown={(event) => event.key === 'Escape' && event.stopPropagation()}
      >
        <SheetMenuLines
          lines={lines}
          spot={{ page: viewPage, x: 0, y: 0, annotationId: null }}
          review={review}
          host={host}
          size={{ width: 0, height: 0 }}
          annotation={null}
          room={null}
          countAlike={null}
          measured={measured}
          onOpen={() => {}}
          onMeasureFrom={() => {}}
          extra={{ fit: { icon: <Shrink />, label: viewer('viewer.fitWord'), onSelect: at.fit } }}
        />
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
