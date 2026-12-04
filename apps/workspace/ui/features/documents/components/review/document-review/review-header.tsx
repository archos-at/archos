'use client'

import { type Dispatch, type JSX, type ReactNode, type SetStateAction } from 'react'
import { ExternalLink, Link2, MoreHorizontal, PanelRight, ScanSearch, Share2, TableProperties, UserPlus, X } from 'lucide-react'
import { ActionMenu, type ActionMenuEntry } from '@/components/ui/action-menu'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { MiddleTruncate } from '@/components/ui/middle-truncate'
import { useLocale, useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import { roomScheduleCopy } from '@/i18n/namespaces/room-schedule'
import { sheetReviewCopy } from '@/i18n/namespaces/sheet-review'
import type { DocumentReview as ReviewState } from '../../../hooks/use-document-review'
import { hasLiveMarks, openMarksLabel, openMarksShortLabel } from '../../open-marks-chip'
import type { useReviewList } from '../review-list'
import { AgentReview } from './agent-review'
import { Presence } from './presence'
import { GuestAccessBadge } from '@/features/guest-review/components/guest-access'

export function ReviewHeader({
  review,
  documentName,
  revisionLabel,
  close,
  following,
  setFollowing,
  popoutHref,
  popout,
  copyText,
  list,
  exportMenu,
  planCheckAction = null,
  walkProposals,
  agentOffered,
  onRoomSchedule,
  onInvite,
  revisionMenu = null,
  changesControl = null,
  meeting = null,
  sheet = false,
}: {
  review: ReviewState
  documentName: string
  revisionLabel?: string | null
  close: () => void
  following: string | null
  setFollowing: Dispatch<SetStateAction<string | null>>
  popoutHref: string | null
  popout: () => void
  copyText: (text: string) => void
  list: ReturnType<typeof useReviewList>
  exportMenu: ReactNode
  planCheckAction?: ReactNode
  walkProposals: () => void
  agentOffered: boolean
  onRoomSchedule?: () => void
  /** Starts a review round, or invites into the open one. */
  onInvite?: () => void
  /** "Revision 4 ▾": the revisions of this sheet. */
  revisionMenu?: ReactNode
  /** "8 changes since Revision 3 · 7 to note": the lens on what the revision touched. */
  changesControl?: ReactNode
  meeting?: { status: ReactNode; people: ReactNode } | null
  sheet?: boolean
}): JSX.Element {
  const t = useTranslations(filesCopy)
  const schedule = useTranslations(roomScheduleCopy)
  const sheetCopy = useTranslations(sheetReviewCopy)
  const { locale } = useLocale()
  const { room } = review
  const { beside: listBeside } = list
  const more: ActionMenuEntry[] = [
    ...(popoutHref && !sheet
      ? [
          { type: 'item' as const, id: 'popout', label: t('review.popout'), icon: ExternalLink, testId: 'review-popout', attr: 'review-popout', onSelect: popout },
          {
            type: 'item' as const,
            id: 'link',
            label: t('review.copyReviewLink'),
            icon: Link2,
            testId: 'review-copy-link',
            attr: 'review-copy-link',
            onSelect: () => copyText(new URL(popoutHref, window.location.href).toString()),
          },
        ]
      : []),
    ...(review.rooms.available && !sheet
      ? [
          {
            type: 'item' as const,
            id: 'rooms',
            label: t('review.measure.rooms.detect'),
            icon: ScanSearch,
            testId: 'review-detect-rooms',
            attr: 'review-detect-rooms',
            onSelect: () => {
              review.setTool('measure')
              review.rooms.request()
            },
          },
        ]
      : []),
    ...(onRoomSchedule
      ? [{ type: 'item' as const, id: 'schedule', label: schedule('action'), icon: TableProperties, testId: 'review-room-schedule', attr: 'review-room-schedule', onSelect: onRoomSchedule }]
      : []),
  ]
  return (
    <header className="flex min-h-13 shrink-0 items-center gap-3 border-b px-3 pt-[env(safe-area-inset-top)] pr-[max(0.75rem,env(safe-area-inset-right))] pl-[max(0.75rem,env(safe-area-inset-left))] max-sm:flex-wrap max-sm:gap-x-2 max-sm:gap-y-0">
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="size-8 shrink-0 pointer-coarse:size-11"
        aria-label={t('review.close')}
        title={`${t('review.close')} (Esc)`}
        onClick={close}
      >
        <X className="size-4" aria-hidden />
      </Button>
      {/* On a phone the name has a row of its own, under the close and the
          faces: beside them it kept ~40px, „G…_Index-C.pdf". Cut in the
          middle where even the row is short: the index at its end is what
          says which Fassung is under review. The line under it wraps there
          rather than lose the count. */}
      <div className="flex min-w-0 flex-1 items-center gap-4 max-sm:order-last max-sm:basis-full max-sm:pb-2">
        <DialogTitle className="text-foreground flex min-w-0 text-lg leading-7 font-semibold">
          <MiddleTruncate text={documentName} tail={12} />
        </DialogTitle>
        {revisionMenu ?? (revisionLabel && <span className="text-foreground shrink-0 text-base">{revisionLabel}</span>)}
        {changesControl}
        {meeting?.status}
        <DialogDescription className="sr-only">
          {[
            revisionLabel,
            review.revision?.replacedBy
              ? t('review.replacedBy', { name: review.revision.replacedBy.filename })
              : review.revision?.replaces[0]
                ? t('review.replaces', { name: review.revision.replaces[0].filename })
                : null,
            hasLiveMarks(review.counts) ? openMarksShortLabel(t, review.counts) : t('review.nothingOpen'),
          ]
            .filter(Boolean)
            .join(' · ')}
        </DialogDescription>
      </div>
      <div className="ml-auto flex shrink-0 items-center gap-3 max-sm:gap-2">
        {room.status === 'offline' && (
          <span
            className="text-muted-foreground text-[11px] font-medium"
            data-testid="review-offline"
            title={t('review.offlineHint')}
            role="status"
          >
            {t('review.offline')}
          </span>
        )}
        {meeting ? meeting.people : <Presence review={review} following={following} onFollow={setFollowing} />}
        {popoutHref && sheet && (
          <DropdownMenu modal={false}>
            <DropdownMenuTrigger asChild>
              <Button type="button" variant="ghost" size="sm" className="h-8 gap-1.5 pointer-coarse:h-11" data-testid="review-share" aria-label={sheetCopy('share.label')}>
                <Share2 className="size-3.5" aria-hidden />
                <span className="max-md:hidden">{sheetCopy('share.label')}</span>
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-64">
              <DropdownMenuItem data-testid="review-copy-link" onSelect={() => copyText(new URL(popoutHref, window.location.href).toString())} className="items-start gap-2.5 py-2">
                <Link2 className="text-muted-foreground mt-0.5 size-4" aria-hidden />
                <span className="flex flex-col">
                  <span className="text-name">{sheetCopy('share.copyLink')}</span>
                  <span className="text-meta text-muted-foreground">{sheetCopy('share.copyLinkHint')}</span>
                </span>
              </DropdownMenuItem>
              <DropdownMenuItem data-testid="review-popout" onSelect={popout} className="gap-2.5 py-2">
                <ExternalLink className="text-muted-foreground size-4" aria-hidden />
                <span className="text-name">{sheetCopy('share.window')}</span>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
        {planCheckAction}
        {listBeside && exportMenu}
        {agentOffered && <AgentReview review={review} onWalk={walkProposals} primary={sheet} />}
        {onInvite && !meeting && (
          <Button
            type="button"
            variant="secondary"
            className="gap-2"
            data-attr="review-invite"
            data-testid="review-invite"
            onClick={onInvite}
          >
            <UserPlus className="size-4" aria-hidden />
            <span className="max-md:hidden">{review.round.open ? t('review.start.invite') : t('review.start.open')}</span>
          </Button>
        )}
        <GuestAccessBadge />
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="size-9 pointer-coarse:size-11"
          aria-haspopup={listBeside ? undefined : 'dialog'}
          aria-expanded={list.expanded}
          aria-label={t('review.listOpen', {
            marks: hasLiveMarks(review.counts) ? openMarksLabel(t, locale, review.counts) : t('review.nothingOpen'),
          })}
          data-testid="review-list-open"
          onClick={list.toggle}
        >
          <PanelRight className="size-4.5" aria-hidden />
        </Button>
        {more.length > 0 && (
          <ActionMenu
            mode="dropdown"
            entries={more}
            trigger={
              <Button type="button" variant="ghost" size="icon" className="size-9 pointer-coarse:size-11" aria-label={t('review.more')} data-testid="review-more">
                <MoreHorizontal className="size-4.5" aria-hidden />
              </Button>
            }
          />
        )}
      </div>
    </header>
  )
}
