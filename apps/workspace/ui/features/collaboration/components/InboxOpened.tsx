'use client'

import type { JSX, ReactNode } from 'react'
import Link from 'next/link'
import { usePathname, useSearchParams } from 'next/navigation'
import { Undo2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { namespaceRoot, useLocale, useTranslations } from '@/i18n'
import { collaborationCopy } from '@/i18n/namespaces/collaboration'
import { filesCopy } from '@/i18n/namespaces/files'
import { formatAbsoluteTime, formatRelativeTime } from '@/lib/format'
import { movesFor } from '@/lib/inbox/inbox-state'
import { inboxItemCopy } from '@/lib/inbox/item-copy'
import { listAssignmentCandidates } from '@/lib/assignments/client'
import { listIssueAssignees } from '@/lib/project-issues/client'
import { MAX_ISSUE_BODY } from '@/lib/project-issues/wire'
import type { InboxItemView } from '@/lib/inbox/types'
import { Composer, type ComposerSend } from '@/features/documents'
import { withReviewBack } from '@/features/documents/review-links'
import { UploadPane, UploadReportLines } from '@/features/uploads'
import { MARK_CLIENT, replyOnMark, wakesAgent, type InboxMarkClient } from '../hooks/use-mark-answer'
import { ISSUE_CLIENT, useInboxIssue, type InboxIssueClient } from '../hooks/use-inbox-issue'
import { useInboxMark, type InboxMarkLoad } from '../hooks/use-inbox-mark'
import { normNoticeOf } from '../lib/inbox-norm-notice'
import { isOpenRequest } from '../lib/inbox-queue'
import { leadOf } from '../lib/inbox-lead'
import { asksIfOver, inboxReason } from '../lib/inbox-reason'
import { finishesAtSource } from '../hooks/use-inbox-moves'
import { InboxDueBadge, type InboxEntryMoves } from './InboxEntry'
import { InboxLaterMenu } from './InboxLaterMenu'
import { InboxMarkPlace, InboxThread, markReplies } from './InboxMarkPlace'
import { InboxNormActions, InboxNormLines } from './InboxNormNotice'
import { InboxOutcome } from './InboxOutcome'
import { InboxPassOn } from './InboxPassOn'
import { InboxProposalDecision } from './InboxProposalDecision'
import { InboxRevisionChanges } from './InboxRevisionChanges'
import { InboxReviewDecision } from './InboxReviewDecision'
import { InboxWhy } from './InboxWhy'
import { documentLifecycleClient } from '@/lib/documents/lifecycle-client'

export interface InboxOpenedProps {
  item: InboxItemView
  viewerId?: string | null
  steps?: ReactNode
  /** What happened to the same matter, newest first. */
  happened?: readonly InboxItemView[]
  moves: InboxEntryMoves
  laterOpen?: boolean
  onLaterOpenChange?: (open: boolean) => void
  onAnswered: (item: InboxItemView) => void
  /** Opens one of what happened. */
  onPick?: (item: InboxItemView) => void
  /** The reader gave it to someone else. */
  onPassedOn?: (item: InboxItemView) => void
  /** The other requests of the same matter. */
  same?: readonly InboxItemView[]
  /** The reader decided these here. */
  onDecided?: (items: readonly InboxItemView[]) => void
  markClient?: InboxMarkClient
  issueClient?: InboxIssueClient
  loadMark?: InboxMarkLoad
}

export function InboxOpened({
  item,
  viewerId = null,
  steps = null,
  happened = [],
  moves,
  laterOpen,
  onLaterOpenChange,
  onAnswered,
  onPick,
  onPassedOn,
  same,
  onDecided,
  markClient = MARK_CLIENT,
  issueClient = ISSUE_CLIENT,
  loadMark,
}: InboxOpenedProps): JSX.Element {
  const t = useTranslations(collaborationCopy)
  const tFiles = useTranslations(filesCopy)
  const { locale } = useLocale()
  const pathname = usePathname()
  const query = useSearchParams()?.toString()
  const here = pathname ? `${pathname}${query ? `?${query}` : ''}` : null
  const { mark, loading, failed, replace } = useInboxMark(item, loadMark)
  const { detail: point, failed: pointFailed, reply: replyOnPoint } = useInboxIssue(item, issueClient)
  const { title, body, how } = inboxItemCopy(item, t, namespaceRoot(collaborationCopy, locale), locale)
  const markEntry = loading || mark !== null || failed
  const open = isOpenRequest(item)
  const answerHere = open && item.answerIn === 'row' && mark !== null && mark.status === 'open'
  const answerPoint = point !== null && point.canChange && point.issue.status === 'open' && !item.archived
  const answerInReview = open && item.answerIn === 'review'
  const doneIsTheAnswer = finishesAtSource(item)
  const possible = movesFor(item)
  const canDecideReview =
    item.type === 'document.review_requested' && open && item.resourceType === 'document' && item.anchorId !== null && item.subject !== null
  const decidesProposal = item.type === 'agent.proposal_waiting' && open && item.anchorId !== null
  const normNotice = item.href ? normNoticeOf(item) : null
  const href = item.href ? (markEntry ? withReviewBack(item.href, here) : item.href) : null
  const { lead, detail } = leadOf(item, title)
  const headline = mark?.body ?? point?.issue.body ?? lead
  const said = inboxReason(item, t) ?? (lead === title ? null : title)
  const quoted = detail !== null && detail !== title && !mark && !point && !normNotice && !decidesProposal ? detail : null
  const place = [item.projectName ?? t('inbox.page.personal'), item.subject !== item.projectName ? item.subject : null]
    .filter(Boolean)
    .join(', ')
  const more = body ?? how
  const showBody = more !== null && !answerHere && !point && !answerInReview && !normNotice && !canDecideReview && !decidesProposal && more !== headline && more !== said && more !== quoted
  const asksSomething = answerHere || answerPoint || answerInReview || canDecideReview || decidesProposal || normNotice !== null

  const send = async (text: string, how: ComposerSend) => {
    if (!mark) return
    const { annotation, kept, untold, wake } = await replyOnMark(markClient, mark.documentId, mark.id, text, how)
    replace(annotation)
    const sent = t(wake === 'off' ? 'inbox.mark.sentAgentNotAsked' : 'inbox.mark.sent')
    const notTold =
      untold.length === 0 ? null : untold.length === 1 ? tFiles('review.mentions.untoldOne', { name: untold[0] }) : tFiles('review.mentions.untoldMany', { names: untold.join(', ') })
    toast(sent, notTold ? { description: notTold } : undefined)
    onAnswered(item)
    return kept
  }

  const sendOnPoint = async (text: string): Promise<void> => {
    await replyOnPoint(text)
    toast(t('inbox.mark.sent'))
    onAnswered(item)
  }

  const asker = item.askedBy && item.askedBy !== viewerId ? (item.askedByName ?? t('inbox.unknownActor')) : null
  const assigned = open && item.type === 'annotation.assigned_to_you'
  const showsPlace = mark !== null && href !== null && mark.onCurrentRevision

  return (
    <article className="flex min-h-full min-w-0 flex-col" data-testid="inbox-opened-entry" data-type={item.type}>
      <div className="shrink-0">
        {loading ? (
          <Skeleton className="h-[44svh] w-full rounded-none" />
        ) : (
          showsPlace && (
            <div className="arrives">
              <InboxMarkPlace mark={mark} documentName={item.subject ?? ''} href={href} />
            </div>
          )
        )}
      </div>
      <div className="flex max-w-3xl flex-1 flex-col gap-6 px-5 py-6 md:px-10 md:py-8">
        <header className="flex flex-col gap-2">
          <div className="flex min-h-8 items-center justify-between gap-3">
            <p className="text-muted-foreground min-w-0 truncate text-sm" data-testid="inbox-opened-place">
              {place}
            </p>
            <span className="flex shrink-0 items-center gap-2">
              <InboxOutcome item={item} />
              <InboxDueBadge item={item} />
              {steps}
            </span>
          </div>
          <h2 className="whitespace-pre-line wrap-anywhere text-pretty text-xl font-medium leading-snug" data-testid="inbox-opened-title">
            {headline}
          </h2>
          <p className="text-muted-foreground">
            {said && <span>{said}, </span>}
            <time dateTime={item.updatedAt} title={formatAbsoluteTime(item.updatedAt, locale)}>
              {formatRelativeTime(item.updatedAt, locale)}
            </time>
          </p>
        </header>

        <div className="flex flex-col gap-5 empty:hidden" data-testid="inbox-opened-body">
          {quoted && <p className="whitespace-pre-line leading-relaxed">{quoted}</p>}
          {showBody && <p className="leading-relaxed">{more}</p>}
          {failed && <p className="arrives text-muted-foreground">{t('inbox.page.markFailed')}</p>}
          {mark && href && !showsPlace && <InboxMarkPlace mark={mark} documentName={item.subject ?? ''} href={href} />}
          {pointFailed && <p className="arrives text-muted-foreground">{tFiles('openPoints.issue.loadFailed')}</p>}
          {mark && <InboxThread replies={markReplies(mark)} viewerId={viewerId} />}
          {point && <InboxThread replies={point.replies} viewerId={viewerId} />}
          {answerHere && mark && (
            <Composer
              key={mark.id}
              testId="inbox-opened-reply"
              placeholder={asker ? t('inbox.mark.replyTo', { name: asker }) : t('inbox.mark.replyLabel', { related: mark.number })}
              submitLabel={t('inbox.mark.send')}
              documentId={mark.documentId}
              mentionAgent={wakesAgent(item)}
              describeFailure={() => t('inbox.mark.failed')}
              onSubmit={send}
            />
          )}
          {answerPoint && (
            <Composer
              key={point.issue.id}
              testId="inbox-opened-reply"
              placeholder={asker ? t('inbox.mark.replyTo', { name: asker }) : tFiles('review.replyPlaceholder')}
              submitLabel={t('inbox.mark.send')}
              maxLength={MAX_ISSUE_BODY}
              describeFailure={() => t('inbox.mark.failed')}
              onSubmit={sendOnPoint}
            />
          )}
          {normNotice && <InboxNormLines notice={normNotice} body={body} />}
          {normNotice && <InboxNormActions item={item} notice={normNotice} />}
          {canDecideReview && <InboxReviewDecision item={item} reviewClient={documentLifecycleClient} />}
          {item.uploadReport && item.state !== 'inert' && <UploadReportLines report={item.uploadReport} />}
          {item.type === 'upload.completed' && item.state !== 'inert' && <UploadPane batchId={item.resourceId} />}
          {decidesProposal && item.anchorId && <InboxProposalDecision item={{ ...item, anchorId: item.anchorId }} same={same} onDecided={onDecided} />}
          {item.type === 'document.new_revision' && item.href && <InboxRevisionChanges documentId={item.resourceId} />}
          {happened.length > 0 && <Happened items={happened} onPick={onPick} />}
        </div>

        <footer className="flex flex-wrap items-center gap-2">
          {possible.includes('finish') && doneIsTheAnswer && <DoneButton onDone={() => moves.finish(item)} main />}
          {href && (
            <Button asChild variant={asksSomething ? 'secondary' : 'default'}>
              <Link href={href} data-testid="inbox-opened-go" data-attr="inbox-opened-go">
                {answerInReview ? t('inbox.mark.answerInReview') : markEntry ? t('inbox.page.review') : t('inbox.page.go')}
              </Link>
            </Button>
          )}
          {assigned && mark?.status === 'open' && (
            <InboxPassOn
              viewerId={viewerId}
              whoCanTakeIt={() => listAssignmentCandidates('document', mark.documentId, { access: 'write' })}
              giveTo={(assigneeUserId) => markClient.update(mark.documentId, mark.id, { assigneeUserId })}
              onPassed={() => onPassedOn?.(item)}
            />
          )}
          {assigned && answerPoint && (
            <InboxPassOn
              viewerId={viewerId}
              whoCanTakeIt={() => listIssueAssignees(point.issue.projectId)}
              giveTo={(assigneeUserId) => issueClient.update(point.issue.projectId, point.issue.id, { assigneeUserId })}
              onPassed={() => onPassedOn?.(item)}
            />
          )}
          {possible.includes('postpone') && (
            <InboxLaterMenu align="start" open={laterOpen} onOpenChange={onLaterOpenChange} toldTo={asker} onLater={(until) => moves.postpone(item, until)}>
              <Button variant="secondary" data-testid="inbox-opened-later" data-attr="inbox-opened-later">
                {t(asker && !asksIfOver(item) ? 'inbox.move.sayWhen' : 'inbox.move.later')}
              </Button>
            </InboxLaterMenu>
          )}
          {possible.includes('finish') && !doneIsTheAnswer && <DoneButton onDone={() => moves.finish(item)} />}
          {possible.includes('bring-back') && (
            <Button variant="secondary" onClick={() => moves.bringBack(item)} data-testid="inbox-opened-back" data-attr="inbox-opened-bring-back">
              <Undo2 aria-hidden />
              {t('inbox.move.back')}
            </Button>
          )}
        </footer>
        <div className="mt-auto pt-4">
          <InboxWhy item={item} />
        </div>
      </div>
    </article>
  )
}

function DoneButton({ onDone, main = false }: { onDone: () => void; main?: boolean }): JSX.Element {
  const t = useTranslations(collaborationCopy)
  return (
    <Button variant={main ? 'default' : 'ghost'} onClick={onDone} data-testid="inbox-opened-done" data-attr="inbox-opened-done">
      {t('inbox.move.done')}
    </Button>
  )
}

export function isSettledByAnswer(item: InboxItemView): boolean {
  return item.type === 'agent.asks_you' || item.type === 'annotation.mentioned' || item.type === 'agent.proposal_waiting'
}

const HAPPENED_SHOWN = 4

function Happened({ items, onPick }: { items: readonly InboxItemView[]; onPick?: (item: InboxItemView) => void }): JSX.Element {
  const t = useTranslations(collaborationCopy)
  const { locale } = useLocale()
  return (
    <ul className="text-muted-foreground flex flex-col gap-1 text-sm leading-6" data-testid="inbox-happened">
      <li className="text-foreground font-medium">{t('inbox.page.happened')}</li>
      {items.slice(0, HAPPENED_SHOWN).map((item) => (
        <li key={item.id}>
          <button type="button" className="text-left underline-offset-4 hover:text-foreground hover:underline" onClick={() => onPick?.(item)} data-testid="inbox-happened-open" data-attr="inbox-happened-open">
            {inboxItemCopy(item, t, namespaceRoot(collaborationCopy, locale), locale).title}
          </button>
          {', '}
          <time dateTime={item.updatedAt}>{formatRelativeTime(item.updatedAt, locale)}</time>
        </li>
      ))}
    </ul>
  )
}
