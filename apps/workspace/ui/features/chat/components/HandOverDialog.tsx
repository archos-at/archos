'use client'

import { useId, useState, type JSX } from 'react'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { IssueFields, useIssuePeople } from '@/components/project-issue/issue-fields'
import { useBackCloses } from '@/hooks/use-back-closes'
import { useUnsavedEditGuard } from '@/components/ui/unsaved-edit-confirm'
import { BusyButton } from '@/components/ui/busy-button'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Field, FieldError, FieldLabel } from '@/components/ui/field'
import { Textarea } from '@/components/ui/textarea'
import { useTranslations } from '@/i18n'
import { chatCopy } from '@/i18n/namespaces/chat'
import { filesCopy } from '@/i18n/namespaces/files'
import { AnnotationRequestError } from '@/lib/annotations/client'
import { createProjectIssue } from '@/lib/project-issues/client'
import { notePointHandedOver, readHandedPoints, usePointsOfAnswer } from '../stores/handed-points-store'
import { AlreadyHandedOver } from './AlreadyHandedOver'
import { ISSUE_REFUSAL, MAX_ISSUE_BODY, projectIssueHref, sameIssueText } from '@/lib/project-issues/wire'

const REFUSALS = {
  [ISSUE_REFUSAL.notForTheProject]: 'handOver.notForTheProject',
  [ISSUE_REFUSAL.assigneeCannotAnswer]: 'handOver.assigneeCannotAnswer',
  [ISSUE_REFUSAL.readsOnly]: 'handOver.readsOnly',
  [ISSUE_REFUSAL.tooMany]: 'handOver.tooMany',
} as const

type RefusalReason = keyof typeof REFUSALS
const isRefusal = (reason: string | null): reason is RefusalReason => reason !== null && Object.hasOwn(REFUSALS, reason)

const failureKey = (error: unknown): (typeof REFUSALS)[RefusalReason] | 'handOver.failed' =>
  error instanceof AnnotationRequestError && isRefusal(error.reason) ? REFUSALS[error.reason] : 'handOver.failed'

export interface HandedOver {
  projectId: string
  conversationId: string
  messageId: string
  text: string
  /** One marked passage of the answer, not the whole of it. */
  passage?: boolean
}

export function HandOverDialog({ from, onClose }: { from: HandedOver; onClose: () => void }): JSX.Element {
  const t = useTranslations(chatCopy)
  const tFiles = useTranslations(filesCopy)
  const router = useRouter()
  const bodyId = useId()
  const { projectId, conversationId, messageId } = from
  const [opener] = useState(() => document.activeElement)
  const [body, setBody] = useState(() => from.text.slice(0, MAX_ISSUE_BODY))
  const [assignee, setAssignee] = useState<{ userId: string; name: string } | null>(null)
  const [dueOn, setDueOn] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<ReturnType<typeof failureKey> | null>(null)
  const points = usePointsOfAnswer(messageId)
  const [again, setAgain] = useState(false)
  const [refused, setRefused] = useState(false)
  const sayingThis = (text: string) => points.filter((point) => sameIssueText(point.body, text))
  const repeated = refused ? sayingThis(body) : from.passage ? sayingThis(from.text.slice(0, MAX_ISSUE_BODY)) : points
  const asksFirst = repeated.length > 0 && !again && !busy
  const people = useIssuePeople(projectId, true)
  const barred = people.failure instanceof AnnotationRequestError && [403, 404].includes(people.failure.status)
  const said = barred ? 'handOver.notAllowed' : failure

  const changed = !asksFirst && (body !== from.text.slice(0, MAX_ISSUE_BODY) || assignee !== null || dueOn !== null)
  const guard = useUnsavedEditGuard({ dirty: changed, onOpenChange: (open) => !open && onClose() })
  const leave = (): boolean => {
    if (!busy) guard.onOpenChange(false)
    return !busy && !changed
  }
  useBackCloses(true, leave)

  const submit = async (): Promise<void> => {
    setBusy(true)
    setFailure(null)
    try {
      const issue = await createProjectIssue(projectId, {
        conversationId,
        messageId,
        body: body.trim(),
        assigneeUserId: assignee?.userId ?? null,
        dueOn,
        ...(again && { again }),
      })
      notePointHandedOver({ ...issue, messageId })
      const { number } = issue
      toast.success(assignee ? t('handOver.doneFor', { number, name: assignee.name }) : t('handOver.done', { number }), {
        action: { label: t('handOver.show'), onClick: () => router.push(projectIssueHref(projectId, issue.id)) },
      })
      onClose()
    } catch (error) {
      if (error instanceof AnnotationRequestError && error.reason === ISSUE_REFUSAL.alreadyHandedOver) {
        const known = await readHandedPoints(projectId, conversationId).catch(() => [])
        if (known.some((point) => point.messageId === messageId && sameIssueText(point.body, body))) setRefused(true)
        else setFailure('handOver.failed')
      } else setFailure(failureKey(error))
      setBusy(false)
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && leave()}>
      <DialogContent
        className="sm:max-w-lg"
        data-testid="hand-over-dialog"
        onCloseAutoFocus={(event) => {
          if (!(opener instanceof HTMLElement) || !opener.isConnected) return
          event.preventDefault()
          opener.focus()
        }}
      >
        <DialogHeader>
          <DialogTitle>{t(asksFirst ? 'handOver.alreadyTitle' : 'handOver.title')}</DialogTitle>
          <DialogDescription>{t(asksFirst ? (refused || from.passage ? 'handOver.alreadyThisText' : 'handOver.alreadyDescription') : 'handOver.description')}</DialogDescription>
        </DialogHeader>
        {asksFirst && <AlreadyHandedOver points={repeated} onAgain={() => setAgain(true)} onClose={onClose} />}
        <form
          hidden={asksFirst}
          className={asksFirst ? undefined : 'flex flex-col gap-4'}
          onSubmit={(event) => {
            event.preventDefault()
            void submit()
          }}
        >
          {from.passage && points.length > 0 && (
            <p className="text-muted-foreground text-xs" data-testid="points-of-this-answer">
              {t('handOver.fromThisAnswer', {
                points: points
                  .map(({ number, assigneeName }) => [tFiles('openPoints.issue.number', { number }), assigneeName].filter(Boolean).join(' · '))
                  .join(', '),
              })}
            </p>
          )}
          <Field>
            <FieldLabel htmlFor={bodyId}>{tFiles('openPoints.issue.fields.body')}</FieldLabel>
            <Textarea
              id={bodyId}
              value={body}
              rows={4}
              maxLength={MAX_ISSUE_BODY}
              className="max-h-48"
              onChange={(event) => setBody(event.target.value)}
              data-testid="hand-over-body"
            />
          </Field>
          <IssueFields people={barred ? { people: [], failure: null } : people} assignee={assignee} dueOn={dueOn} onAssignee={setAssignee} onDueOn={setDueOn} disabled={barred} />
          {said && <FieldError data-testid="hand-over-error">{t(said)}</FieldError>}
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={leave} disabled={busy} data-attr="hand-over-cancel">
              {t('handOver.cancel')}
            </Button>
            <BusyButton
              type="submit"
              busy={busy}
              busyLabel={t('handOver.submitting')}
              disabled={barred || body.trim() === ''}
              data-attr="hand-over-submit"
              data-testid="hand-over-submit"
            >
              {t('handOver.submit')}
            </BusyButton>
          </DialogFooter>
        </form>
      </DialogContent>
      {guard.question}
    </Dialog>
  )
}
