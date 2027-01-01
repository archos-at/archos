'use client'

import { useHeightGlide } from '@/components/motion/height-glide'
import { PresentRows } from '@/components/motion/presence-list'
import type { JSX, ReactNode } from 'react'
import { useEffect, useRef, useState, type Ref } from 'react'
import Link from 'next/link'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Chip } from '@/components/ui/chip'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Label } from '@/components/ui/label'
import { Quote } from '@/components/ui/quote'
import { Textarea } from '@/components/ui/textarea'
import { useUnsavedEditGuard } from '@/components/ui/unsaved-edit-confirm'
import { WhileOpen } from '@/components/ui/while-open'
import {
  confirmTopicAgreement,
  getTopicMailText,
  markTopicAgreement,
  revokeTopicAgreement,
} from '@/adapters/api/project-topics-client'
import { ApiRequestError } from '@/adapters/api/api-error'
import { documentFilesHref } from '@/features/documents'
import { useLocale, useTranslations } from '@/i18n'
import { mailTopicsCopy } from '@/i18n/namespaces/mail-topics'
import { partyLabel } from '@/lib/project-parties/party-vocabulary'
import type {
  TopicAgreementCreateInput,
  TopicAgreementRevokeInput,
  TopicAgreementsView,
  TopicAgreementView,
  TopicMailTextView,
  TopicMailView,
} from '@/lib/project-topics/project-topics-wire'
import { AGREEMENT_QUOTE_MAX, AGREEMENT_REASON_MAX, agreementQuote, quoteOccursIn } from '@/lib/project-topics/topic-vocabulary'

export interface AgreementClient {
  mailText(projectId: string, topicId: string, entryId: string): Promise<TopicMailTextView>
  mark(projectId: string, topicId: string, body: TopicAgreementCreateInput): Promise<void>
  confirm(projectId: string, topicId: string, agreementId: string): Promise<void>
  revoke(projectId: string, topicId: string, agreementId: string, body: TopicAgreementRevokeInput): Promise<void>
}

export const agreementClient: AgreementClient = {
  mailText: (projectId, topicId, entryId) => getTopicMailText(projectId, topicId, entryId),
  mark: markTopicAgreement,
  confirm: confirmTopicAgreement,
  revoke: revokeTopicAgreement,
}

export interface AgreementGroups {
  current: TopicAgreementView | null
  proposals: TopicAgreementView[]
  history: TopicAgreementView[]
}

export function agreementGroups(view: TopicAgreementsView): AgreementGroups {
  const currentId = view.current?.id ?? null
  return {
    current: view.current,
    proposals: view.all.filter((agreement) => agreement.status === 'proposed'),
    history: view.all.filter((agreement) => agreement.id !== currentId && agreement.status !== 'proposed'),
  }
}

/** The text selected inside `container`, folded like a stored quote; empty when the selection lies elsewhere. */
export function quotedSelection(container: Node | null, selection: Pick<Selection, 'rangeCount' | 'toString' | 'getRangeAt'> | null): string {
  if (!container || !selection || selection.rangeCount === 0) return ''
  const range = selection.getRangeAt(0)
  if (!container.contains(range.commonAncestorContainer)) return ''
  return agreementQuote(selection.toString())
}

interface AgreementsProps {
  projectId: string
  topicId: string
  agreements: TopicAgreementsView
  canEdit: boolean
  client: AgreementClient
  onChanged: () => Promise<void>
}

export function TopicAgreements({ projectId, topicId, agreements, canEdit, client, onChanged }: AgreementsProps): JSX.Element {
  const t = useTranslations(mailTopicsCopy)
  const { current, proposals, history } = agreementGroups(agreements)
  const [revoking, setRevoking] = useState<TopicAgreementView | null>(null)
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)

  const act = async (work: () => Promise<void>, done: string): Promise<boolean> => {
    setBusy(true)
    try {
      await work()
      toast.success(done)
      await onChanged()
      return true
    } catch (error) {
      toast.error(error instanceof ApiRequestError && error.reason === 'agreement-revoke-lead-only' ? t('agreements.leadOnly') : t('failed'))
      return false
    } finally {
      setBusy(false)
    }
  }

  const mayRevoke = (agreement: TopicAgreementView) => canEdit && (agreement.status === 'proposed' || agreements.canRevokeAgreed)

  return (
    <section className="flex flex-col gap-3" data-testid="topic-agreements">
      <h2 className="text-sm font-medium">{t('agreements.title')}</h2>
      {current ? (
        <AgreementCard key={current.id} projectId={projectId} agreement={current} testId="topic-agreement-current">
          {mayRevoke(current) && (
            <Button size="sm" variant="secondary" disabled={busy} onClick={() => setRevoking(current)} data-testid="topic-agreement-revoke">
              {t('agreements.revoke')}
            </Button>
          )}
        </AgreementCard>
      ) : (
        <p className="text-muted-foreground text-sm" data-testid="topic-agreements-none">
          {t('agreements.none')}
        </p>
      )}
      {proposals.length > 0 && (
        <div className="flex flex-col gap-2" data-testid="topic-agreement-proposals">
          <p className="text-muted-foreground text-xs">{t('agreements.proposals')}</p>
          <PresentRows>
            {proposals.map((agreement) => (
              <AgreementCard key={agreement.id} projectId={projectId} agreement={agreement} testId="topic-agreement-proposal">
                {canEdit && (
                  <>
                    <Button
                      size="sm"
                      disabled={busy}
                      onClick={() => void act(() => client.confirm(projectId, topicId, agreement.id), t('agreements.confirmed'))}
                      data-testid="topic-agreement-confirm"
                    >
                      {t('agreements.confirm')}
                    </Button>
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={busy}
                      onClick={() => void act(() => client.revoke(projectId, topicId, agreement.id, {}), t('agreements.revokedDone'))}
                      data-testid="topic-agreement-discard"
                    >
                      {t('agreements.discard')}
                    </Button>
                  </>
                )}
              </AgreementCard>
            ))}
          </PresentRows>
        </div>
      )}
      {history.length > 0 && (
        <details className="flex flex-col gap-2" data-testid="topic-agreement-history">
          <summary className="text-muted-foreground cursor-pointer text-xs">{t('agreements.history')}</summary>
          <div className="mt-2 flex flex-col gap-2">
            {history.map((agreement) => (
              <AgreementCard key={agreement.id} projectId={projectId} agreement={agreement} testId="topic-agreement-earlier" muted />
            ))}
          </div>
        </details>
      )}
      <WhileOpen value={revoking}>
        {(revoking, open) => (
          <ConfirmDialog
            open={open}
            onOpenChange={(next) => {
              if (next) return
              setRevoking(null)
              setReason('')
            }}
            title={t('agreements.revokeTitle')}
            description={t('agreements.revokeBody')}
            confirmLabel={t('agreements.revoke')}
            cancelLabel={t('cancel')}
            tone="destructive"
            pending={busy}
            confirmTestId="topic-agreement-revoke-confirm"
            onConfirm={async () => {
              const done = await act(() => client.revoke(projectId, topicId, revoking.id, { reason }), t('agreements.revokedDone'))
              if (done) {
                setRevoking(null)
                setReason('')
              }
            }}
          >
            <Textarea
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              maxLength={AGREEMENT_REASON_MAX}
              placeholder={t('agreements.revokeReason')}
              aria-label={t('agreements.revokeReason')}
              data-testid="topic-agreement-revoke-reason"
            />
          </ConfirmDialog>
        )}
      </WhileOpen>
    </section>
  )
}

interface CardProps {
  projectId: string
  agreement: TopicAgreementView
  testId: string
  muted?: boolean
  children?: JSX.Element | false
  ref?: Ref<HTMLElement>
}

function AgreementCard({ ref, projectId, agreement, testId, muted = false, children }: CardProps): JSX.Element {
  const t = useTranslations(mailTopicsCopy)
  const { locale } = useLocale()
  const day = new Intl.DateTimeFormat(locale, { dateStyle: 'medium' })
  const dateTime = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' })
  const mail = agreement.mail
  const who = !mail.removed && mail.party ? partyLabel(mail.party, locale) : (mail.sender ?? '')
  const nameOf = (name: string | null) => name ?? t('agreements.someone')
  const status =
    agreement.status === 'revoked' && agreement.revoked
      ? t('agreements.revokedBy', { name: nameOf(agreement.revoked.name), date: day.format(new Date(agreement.revoked.at)) })
      : agreement.confirmed
        ? t('agreements.confirmedBy', { name: nameOf(agreement.confirmed.name), date: day.format(new Date(agreement.confirmed.at)) })
        : t('agreements.proposedBy', { name: nameOf(agreement.marked.name), date: day.format(new Date(agreement.marked.at)) })

  return (
    <article ref={ref} className="arrives flex flex-col gap-2" data-testid={testId}>
      <Quote variant="excerpt" className={muted ? 'text-muted-foreground' : undefined}>
        {agreement.quote}
      </Quote>
      <div className="text-muted-foreground flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
        {agreement.status === 'agreed' && !agreement.superseded && <Chip size="sm">{t('agreements.current')}</Chip>}
        {agreement.superseded && (
          <Chip variant="muted" size="sm">
            {t('agreements.superseded')}
          </Chip>
        )}
        {agreement.status === 'revoked' && (
          <Chip variant="muted" size="sm">
            {t('agreements.revoked')}
          </Chip>
        )}
        <span>{t('agreements.from', { date: dateTime.format(new Date(mail.sentAt)), who })}</span>
        {mail.removed ? (
          <Chip variant="muted" size="sm" data-testid="topic-agreement-mail-removed">
            {t('agreements.mailRemoved')}
          </Chip>
        ) : (
          <Link href={documentFilesHref(projectId, mail.documentId)} className="hover:underline [overflow-wrap:anywhere]" data-attr="topic-agreement-open-thread">
            {mail.threadName}
          </Link>
        )}
      </div>
      <p className="text-muted-foreground text-xs">
        {status}
        {agreement.revoked?.reason ? ` – ${agreement.revoked.reason}` : ''}
      </p>
      {children && <div className="flex gap-2">{children}</div>}
    </article>
  )
}

interface QuoteDialogProps {
  open?: boolean
  projectId: string
  topicId: string
  mail: TopicMailView
  client: AgreementClient
  onClose: () => void
  onDone: () => Promise<void>
}

/** The mail lands in a height that follows. Its own component: the ref stands from the dialog's first frame. */
function MailTextFrame({ shown, children }: { shown: string; children: ReactNode }): JSX.Element {
  const frame = useRef<HTMLDivElement>(null)
  useHeightGlide(frame, shown)
  return (
    <div ref={frame} className="min-w-0">
      {children}
    </div>
  )
}

export function QuoteDialog({ open = true, projectId, topicId, mail, client, onClose, onDone }: QuoteDialogProps): JSX.Element {
  const t = useTranslations(mailTopicsCopy)
  const [text, setText] = useState<TopicMailTextView | null>(null)
  const [quote, setQuote] = useState('')
  const [confirmNow, setConfirmNow] = useState(true)
  const [busy, setBusy] = useState(false)
  const body = useRef<HTMLDivElement>(null)

  useEffect(() => {
    let live = true
    client.mailText(projectId, topicId, mail.entryId).then(
      (loaded) => live && setText(loaded),
      () => {
        if (!live) return
        toast.error(t('failed'))
        onClose()
      },
    )
    return () => {
      live = false
    }
  }, [client, projectId, topicId, mail.entryId, onClose, t])

  const guard = useUnsavedEditGuard({ dirty: quote.trim() !== '' && !busy, onOpenChange: (next) => !next && onClose() })
  const found = text !== null && quoteOccursIn(text.text, quote)

  const keep = async (): Promise<void> => {
    setBusy(true)
    try {
      await client.mark(projectId, topicId, { entryId: mail.entryId, quote, confirm: confirmNow })
      toast.success(confirmNow ? t('agreements.kept') : t('agreements.proposed'))
      await onDone()
      onClose()
    } catch (error) {
      toast.error(error instanceof ApiRequestError && error.reason === 'quote-not-in-mail' ? t('agreements.notInMail') : t('failed'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <Dialog open={open} onOpenChange={guard.onOpenChange}>
        <DialogContent className="sm:max-w-2xl" data-testid="topic-quote-dialog">
          <DialogHeader>
            <DialogTitle>{t('agreements.dialogTitle')}</DialogTitle>
            <DialogDescription>{t('agreements.dialogBody')}</DialogDescription>
          </DialogHeader>
          <MailTextFrame shown={text === null ? 'loading' : 'text'}>
            {text === null ? (
              <p className="text-muted-foreground text-sm">{t('agreements.loading')}</p>
            ) : (
              <div
                ref={body}
                className="arrives rounded-surface bg-muted/40 max-h-72 overflow-y-auto whitespace-pre-wrap px-3 py-2 text-sm [overflow-wrap:anywhere]"
                onMouseUp={() => {
                  const picked = quotedSelection(body.current, window.getSelection())
                  if (picked) setQuote(picked.slice(0, AGREEMENT_QUOTE_MAX))
                }}
                data-testid="topic-quote-mail-text"
              >
                {text.text}
              </div>
            )}
          </MailTextFrame>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="topic-quote-text">{t('agreements.quote')}</Label>
            <Textarea
              id="topic-quote-text"
              value={quote}
              onChange={(event) => setQuote(event.target.value)}
              maxLength={AGREEMENT_QUOTE_MAX}
              data-testid="topic-quote-text"
            />
            {quote.trim() !== '' && text !== null && !found && <p className="text-destructive text-xs">{t('agreements.notInMail')}</p>}
          </div>
          <label className="flex items-center gap-2 text-sm">
            <Checkbox checked={confirmNow} onCheckedChange={(checked) => setConfirmNow(checked === true)} data-testid="topic-quote-confirm-now" />
            {t('agreements.confirmNow')}
          </label>
          <DialogFooter>
            <Button variant="secondary" onClick={onClose} data-testid="topic-quote-cancel">
              {t('cancel')}
            </Button>
            <Button disabled={busy || !found} onClick={() => void keep()} data-testid="topic-quote-keep">
              {t('agreements.keep')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {guard.question}
    </>
  )
}
