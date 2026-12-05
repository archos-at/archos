'use client'

import type { JSX, ReactNode } from 'react'
import { Columns2, ExternalLink, Hash, Link2, MoreHorizontal, Sparkles } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import { sheetReviewCopy } from '@/i18n/namespaces/sheet-review'
import type { CanvasAskState } from '../../../hooks/use-canvas-ask'
import type { DocumentReview } from '../../../hooks/use-document-review'
import { documentReviewOf } from '../../../lib/document-review-ask'
import type { SheetScreen } from '../sheet/use-sheet-screen'

/** The ⋯ of a drawing's header (v1): everything the mockup keeps off the header and the pill. */
export function SheetMoreMenu({
  review,
  agent,
  sheet,
  agentOffered,
  exportMenu,
  popoutHref,
  popout,
  copyText,
}: {
  review: DocumentReview
  agent: CanvasAskState
  sheet: SheetScreen
  agentOffered: boolean
  exportMenu: ReactNode
  popoutHref: string | null
  popout: () => void
  copyText: (text: string) => void
}): JSX.Element {
  const t = useTranslations(sheetReviewCopy)
  const tf = useTranslations(filesCopy)
  const { compare } = sheet
  const check = agentOffered && !documentReviewOf(agent.asks) ? { busy: agent.busy, onCheck: () => agent.ask({ text: tf('review.reviewSeed'), region: null, effort: 'medium' }) } : null
  const rooms = { on: sheet.roomsLayer, ready: sheet.roomsReady, onChange: sheet.setRoomsLayer }
  const link = popoutHref ? { onCopy: () => copyText(new URL(popoutHref, window.location.href).toString()), onWindow: popout } : null
  const comparing = compare.older || compare.other || compare.list
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <Button type="button" variant="ghost" size="icon" className="size-9 pointer-coarse:size-11" aria-label={tf('review.more')} data-testid="review-more">
          <MoreHorizontal className="size-4.5" aria-hidden />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64" data-testid="review-more-menu">
        {check && (
          <DropdownMenuItem disabled={check.busy} onSelect={check.onCheck} data-testid="review-with-agent" data-attr="review-with-agent">
            <Sparkles aria-hidden />
            {t('check')}
          </DropdownMenuItem>
        )}
        {review.tape.available && (
          <DropdownMenuItem onSelect={sheet.startCount} data-testid="review-more-count" data-attr="review-more-count">
            <Hash aria-hidden />
            {t('count.start')}
          </DropdownMenuItem>
        )}
        {review.rooms.available && (
          <DropdownMenuCheckboxItem
            checked={rooms.on}
            disabled={!rooms.ready}
            onCheckedChange={(checked) => rooms.onChange(checked === true)}
            data-testid="review-more-rooms"
            data-attr="review-more-rooms"
          >
            {rooms.ready ? t('layers.rooms') : t('layers.roomsWaiting')}
          </DropdownMenuCheckboxItem>
        )}
        {comparing && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuLabel>{t('compare.title')}</DropdownMenuLabel>
            {compare.older && (
              <DropdownMenuItem onSelect={compare.older.onPick} data-testid="review-compare-older" data-attr="review-compare-older">
                <Columns2 aria-hidden />
                {t('compare.older')}
              </DropdownMenuItem>
            )}
            {compare.other && (
              <DropdownMenuItem onSelect={compare.other} data-testid="review-compare-other" data-attr="review-compare-other">
                <Columns2 aria-hidden />
                {t('compare.other')}
              </DropdownMenuItem>
            )}
            {compare.list && (
              <DropdownMenuItem onSelect={compare.list} data-testid="review-compare-list" data-attr="review-compare-list">
                <Columns2 aria-hidden />
                {t('compare.list')}
              </DropdownMenuItem>
            )}
          </>
        )}
        {(exportMenu || link) && <DropdownMenuSeparator />}
        {exportMenu}
        {link && (
          <>
            <DropdownMenuItem onSelect={link.onCopy} data-testid="review-copy-link" data-attr="review-copy-link">
              <Link2 aria-hidden />
              {t('share.copyLink')}
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={link.onWindow} data-testid="review-popout" data-attr="review-popout">
              <ExternalLink aria-hidden />
              {t('share.window')}
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
