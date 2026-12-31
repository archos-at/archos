'use client'

import { useCallback, useEffect, useState, type JSX } from 'react'
import Link from 'next/link'
import { Check, MessageSquareText, RotateCcw } from 'lucide-react'
import { toast } from 'sonner'
import { Arrival } from '@/components/motion/height-arrival'
import { IssueFields, useIssuePeople } from '@/components/project-issue/issue-fields'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { undoable } from '@/components/ui/undo-toast'
import { useUnsavedEditGuard } from '@/components/ui/unsaved-edit-confirm'
import { FieldError } from '@/components/ui/field'
import { Spinner } from '@/components/ui/spinner'
import { HandedAnswer } from '@/features/chat/handed-answer'
import { useLocale, useTranslations } from '@/i18n'
import { useBackCloses } from '@/hooks/use-back-closes'
import { filesCopy } from '@/i18n/namespaces/files'
import { AnnotationRequestError } from '@/lib/annotations/client'
import { formatDate } from '@/lib/format'
import { readProjectIssue, replyToProjectIssue, updateProjectIssue } from '@/lib/project-issues/client'
import type { ProjectIssueDetail, UpdateProjectIssueRequest } from '@/lib/project-issues/wire'
import { IssueBody } from './issue-body'
import { IssueReplies } from './issue-replies'

type Failure = 'notFound' | 'loadFailed' | 'moved' | 'saveFailed'

const chatHref = (projectId: string, chat: NonNullable<ProjectIssueDetail['chat']>): string =>
  `/app/projects/${encodeURIComponent(projectId)}/chat?session=${encodeURIComponent(chat.conversationId)}#message-${encodeURIComponent(chat.messageId)}`

export function IssueDialog({
  open = true,
  projectId,
  issueId,
  onChanged,
  onClose,
}: {
  open?: boolean
  projectId: string
  issueId: string
  onChanged: () => void
  onClose: () => void
}): JSX.Element {
  const t = useTranslations(filesCopy)
  const { locale } = useLocale()
  const [detail, setDetail] = useState<ProjectIssueDetail | null>(null)
  const [failure, setFailure] = useState<Failure | null>(null)
  const [busy, setBusy] = useState(false)
  const [draft, setDraft] = useState('')
  const [rewording, setRewording] = useState('')
  const unsaved = draft.trim() !== '' || rewording !== ''
  const guard = useUnsavedEditGuard({ dirty: unsaved, onOpenChange: (open) => !open && onClose() })
  useBackCloses(open, () => {
    guard.onOpenChange(false)
    return !unsaved
  })
  const canChange = detail?.canChange === true
  const people = useIssuePeople(projectId, canChange)
  const read = useCallback(
    () =>
      readProjectIssue(projectId, issueId).then(setDetail, (error: unknown) =>
        setFailure(error instanceof AnnotationRequestError && error.status === 404 ? 'notFound' : 'loadFailed')
      ),
    [projectId, issueId]
  )
  useEffect(() => {
    void read()
  }, [read])

  const change = async (input: UpdateProjectIssueRequest): Promise<boolean> => {
    if (!detail || busy) return false
    setBusy(true)
    setFailure(null)
    try {
      const issue = await updateProjectIssue(projectId, issueId, { ...input, expectedStatus: detail.issue.status })
      setDetail({ ...detail, issue })
      onChanged()
      return true
    } catch (error) {
      const moved = error instanceof AnnotationRequestError && error.status === 409
      setFailure(moved ? 'moved' : 'saveFailed')
      if (moved) await read()
      return false
    } finally {
      setBusy(false)
    }
  }

  const settle = async (status: 'resolved' | 'dismissed'): Promise<void> => {
    if (!(await change({ status }))) return
    const reopen = (): void =>
      void updateProjectIssue(projectId, issueId, { status: 'open', expectedStatus: status }).then(onChanged, () => toast.error(t('openPoints.issue.saveFailed')))
    toast(t(`openPoints.issue.settled.${status}`), undoable(t('openPoints.issue.undo'), reopen))
    if (!unsaved) onClose()
  }

  const issue = detail?.issue
  const day = (iso: string) => formatDate(iso, locale)
  const someone = t('openPoints.issue.someone')
  return (
    <>
      <Dialog open={open} onOpenChange={guard.onOpenChange}>
        <DialogContent className="sm:max-w-2xl" data-testid="issue-dialog">
          <DialogHeader>
            <DialogTitle>
              {issue ? t('openPoints.issue.title', { number: issue.number }) : t('openPoints.title')}
            </DialogTitle>
            <DialogDescription>
              {!issue
                ? t(failure ? `openPoints.issue.${failure}` : 'openPoints.issue.loading')
                : issue.status !== 'open' && issue.closedAt
                  ? t('openPoints.issue.closed', { status: t(`openPoints.issue.status.${issue.status}`), name: issue.closedByName ?? someone, date: day(issue.closedAt) })
                  : t('openPoints.issue.from', { name: issue.createdByName ?? someone, date: day(issue.createdAt) })}
            </DialogDescription>
          </DialogHeader>
          {!detail && !failure && (
            <div className="flex justify-center py-8" role="status" aria-label={t('openPoints.issue.loading')}>
              <Spinner size="sm" />
            </div>
          )}
          {detail && issue && (
            <>
              <IssueBody body={issue.body} busy={busy} onSave={canChange && issue.status === 'open' ? (body) => change({ body }) : null} onDraft={setRewording} />
              <IssueFields
                people={people}
                assignee={issue.assigneeUserId ? { userId: issue.assigneeUserId, name: issue.assigneeName } : null}
                dueOn={issue.dueOn}
                onAssignee={(person) => void change({ assigneeUserId: person?.userId ?? null })}
                onDueOn={(dueOn) => dueOn !== issue.dueOn && void change({ dueOn })}
                disabled={!canChange || busy || issue.status !== 'open'}
              />
              <Arrival>
                {failure && <FieldError>{t(`openPoints.issue.${failure}`)}</FieldError>}
              </Arrival>
              <section aria-label={t('openPoints.issue.answer')} className="flex min-w-0 flex-col gap-2 border-t pt-4" data-testid="issue-answer">
                <div className="flex min-h-8 items-center justify-between gap-3">
                  <h3 className="text-muted-foreground text-xs">
                    {detail.answer ? t('openPoints.issue.answered', { date: day(detail.answer.answeredAt) }) : t(detail.answerWithheld ? 'openPoints.issue.answerWithheld' : 'openPoints.issue.noAnswer')}
                  </h3>
                  {detail.chat && (
                    <Button asChild variant="ghost" size="sm" data-attr="issue-open-chat">
                      <Link href={chatHref(projectId, detail.chat)} data-testid="issue-open-chat">
                        <MessageSquareText className="size-3.5" aria-hidden />
                        {t('openPoints.issue.openChat')}
                      </Link>
                    </Button>
                  )}
                </div>
                {detail.answer && <HandedAnswer answer={detail.answer} />}
              </section>
              <IssueReplies
                replies={detail.replies}
                onDraft={setDraft}
                onReply={
                  canChange
                    ? async (body) => {
                        const reply = await replyToProjectIssue(projectId, issueId, body)
                        setDetail((shown) => shown && { ...shown, replies: [...shown.replies, reply] })
                      }
                    : null
                }
              />
              {canChange && (
                <DialogFooter>
                  {issue.status === 'open' ? (
                    <>
                      <Button variant="ghost" disabled={busy} onClick={() => void settle('dismissed')} data-attr="issue-dismiss" data-testid="issue-dismiss">
                        {t('openPoints.issue.dismiss')}
                      </Button>
                      <Button disabled={busy} onClick={() => void settle('resolved')} data-attr="issue-resolve" data-testid="issue-resolve">
                        <Check className="size-4" aria-hidden />
                        {t('openPoints.issue.resolve')}
                      </Button>
                    </>
                  ) : (
                    <Button variant="secondary" disabled={busy} onClick={() => void change({ status: 'open' })} data-attr="issue-reopen" data-testid="issue-reopen">
                      <RotateCcw className="size-4" aria-hidden />
                      {t('openPoints.issue.reopen')}
                    </Button>
                  )}
                </DialogFooter>
              )}
            </>
          )}
        </DialogContent>
      </Dialog>
      {guard.question}
    </>
  )
}
