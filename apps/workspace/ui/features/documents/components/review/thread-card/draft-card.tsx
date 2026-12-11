'use client'

import { useCallback, useRef, useState, type JSX } from 'react'
import { Button } from '@/components/ui/button'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import { MAX_ANNOTATION_TITLE, type PersonKind } from '@/lib/annotations/types'
import { AnnotationRequestError } from '@/lib/annotations/client'
import { ANSWER_REFUSAL } from '@/lib/annotations/answer-annotation-wire'
import { isGuestId } from '@/lib/drawing-reviews/wire'
import type { DraftMention } from '@/lib/mentions/mention-text'
import { isAgentMentionId } from '@/lib/mentions/types'
import type { FileAssignee } from '../../../file-types'
import { askRegionOf } from '../../../hooks/use-canvas-ask'
import type { DocumentReview, ReviewDraft } from '../../../hooks/use-document-review'
import { useAnnotationPhotos } from '../../../hooks/use-annotation-photos'
import { useSelfAssignee } from '../../../hooks/use-self-assignee'
import { Composer, type ComposerHandle } from '../composer'
import { BallLineView } from './ball-line'
import { KindMenu } from './kind-picker'
import { PhotoButton } from '../photos/photo-button'
import { useShareMentioned } from './share-mentioned'
import { VisibilityPicker } from './visibility-chip'
import { ResponsibilityRow } from './responsibility-row'
import { ReviewCard, type CardPlacement } from './review-card'
import { noteAnswerSet } from '../../../answer-draft'

const ANSWER_REFUSAL_COPY = {
  [ANSWER_REFUSAL.noPlace]: 'review.answerDraft.noPlace',
  [ANSWER_REFUSAL.noText]: 'review.answerDraft.noText',
  [ANSWER_REFUSAL.versionChanged]: 'review.answerDraft.versionChanged',
  [ANSWER_REFUSAL.alreadySet]: 'review.answerDraft.alreadySet',
} as const

const isAnswerRefusal = (reason: string | null): reason is keyof typeof ANSWER_REFUSAL_COPY =>
  reason !== null && reason in ANSWER_REFUSAL_COPY

const answerRefusalOf = (error: unknown) =>
  error instanceof AnnotationRequestError && isAnswerRefusal(error.reason) ? ANSWER_REFUSAL_COPY[error.reason] : null

export function DraftCard({
  review,
  draft,
  placement,
  canPickAssignee,
}: {
  review: DocumentReview
  draft: ReviewDraft
  placement: CardPlacement
  canPickAssignee: boolean
}): JSX.Element {
  const t = useTranslations(filesCopy)
  const [kind, setKind] = useState<PersonKind>('defect')
  const [title, setTitle] = useState('')
  const [assignee, setAssignee] = useState<FileAssignee | null>(null)
  const [assigneeChosen, setAssigneeChosen] = useState(false)
  const [dueOn, setDueOn] = useState<string | null>(null)
  const [sharedWith, setSharedWith] = useState<string[]>([])
  const [written, setWritten] = useState(Boolean(draft.body?.trim()))
  const composer = useRef<ComposerHandle | null>(null)
  const photos = useAnnotationPhotos(review.documentId)
  const share = useShareMentioned()
  const bodyRef = useRef<HTMLDivElement | null>(null)
  const self = useSelfAssignee(review)
  const { piloti } = review
  const askAgent = piloti.available
    ? (body: string) => {
        const region = askRegionOf(draft)
        if (body) piloti.ask({ text: body, region })
        else piloti.compose(region)
      }
    : undefined
  const onDraftChange = useCallback(
    ({ body, mentions }: { body: string; mentions: readonly DraftMention[] }) => {
      setWritten(body.trim().length > 0)
      if (assigneeChosen) return
      const first = mentions.find((mention) => !isAgentMentionId(mention.targetId) && !isGuestId(mention.targetId))
      setAssignee(first ? { userId: first.targetId, name: first.display, email: null, profilePictureUrl: null } : null)
    },
    [assigneeChosen]
  )
  const me = review.me
  const to = assignee ? { userId: assignee.userId, name: assignee.name ?? assignee.email ?? '' } : null
  return (
    <ReviewCard placement={placement} testId="review-draft" label={t('review.draftCard')}>
      <div className="px-4 pt-4 pb-3">
        <input
          autoFocus={!draft.body}
          value={title}
          maxLength={MAX_ANNOTATION_TITLE}
          onChange={(event) => setTitle(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
              event.preventDefault()
              bodyRef.current?.querySelector('textarea')?.focus()
            }
            if (event.key === 'Escape') review.setDraft(null)
          }}
          placeholder={t('review.composer.title')}
          aria-label={t('review.composer.title')}
          className="placeholder:text-muted-foreground w-full border-0 bg-transparent p-0 text-base leading-6 font-semibold outline-none! pointer-coarse:min-h-11"
          data-testid="review-draft-title"
        />
        <div ref={bodyRef} className="mt-1">
          <Composer
            bare
            autoFocus={Boolean(draft.body)}
            initialBody={draft.body}
            handleRef={composer}
            onDraftChange={onDraftChange}
            testId="review-draft-body"
            placeholder={t('review.composer.body')}
            submitLabel={t('review.composer.add')}
            onEscape={() => review.setDraft(null)}
            describeFailure={(error) => {
              const refusal = draft.answer ? answerRefusalOf(error) : null
              return refusal ? t(refusal) : null
            }}
            onAskAgent={askAgent}
            documentId={review.documentId}
            photos={photos}
            round={{ people: review.round.review?.people ?? [], namesAssignee: !assigneeChosen && !assignee }}
            onSubmit={async (body, { mentions, photoIds }) => {
              const shownTo = await share.confirm(mentions, sharedWith)
              const created = await review.create({
                kind,
                ...(title.trim() ? { title: title.trim() } : {}),
                body,
                mentions,
                assigneeUserId: assignee?.userId ?? null,
                dueOn,
                ...(shownTo.length > 0 ? { sharedWith: shownTo } : {}),
                ...(photoIds ? { photoIds } : {}),
              })
              if (created && draft.answer) noteAnswerSet(draft.answer.messageId, review.documentId, created.number)
              return created?.mentions
            }}
          />
        </div>
        {me && <BallLineView from={{ userId: me, name: '' }} to={to} ask={kind === 'question' ? 'answer' : 'fix'} me={{ userId: me, name: review.room.self?.name ?? '' }} />}
        <div className="-ml-1.5 mt-2.5 flex flex-wrap items-center gap-x-0.5 gap-y-1">
          <KindMenu value={kind} onChange={setKind} />
          <ResponsibilityRow
            documentId={review.documentId}
            assigneeUserId={assignee?.userId ?? null}
            assigneeName={assignee ? assignee.name || assignee.email || assignee.userId : null}
            dueOn={dueOn}
            editable
            canPickAssignee={canPickAssignee}
            self={self}
            onAssignee={(person) => {
              setAssigneeChosen(true)
              setAssignee(person)
            }}
            onDueOn={setDueOn}
          />
          {!draft.answer && (
            <VisibilityPicker people={review.round.review?.people ?? []} sharedWith={sharedWith} editable onChange={setSharedWith} />
          )}
          <PhotoButton photos={photos} testId="review-draft-photo" />
          {share.dialog}
          <Button
            type="button"
            size="sm"
            className="ml-auto"
            disabled={!written}
            onClick={() => void composer.current?.submit()}
            data-attr="review-draft-add"
            data-testid="review-draft-add"
          >
            {t('review.composer.add')}
          </Button>
        </div>
      </div>
    </ReviewCard>
  )
}
