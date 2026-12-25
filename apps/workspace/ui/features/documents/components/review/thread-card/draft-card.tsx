'use client'

import { useCallback, useMemo, useRef, useState, type JSX } from 'react'
import { X } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import { regionAround } from '@/lib/annotations/region'
import { isGuestId } from '@/lib/drawing-reviews/wire'
import type { DraftMention } from '@/lib/mentions/mention-text'
import { isAgentMentionId } from '@/lib/mentions/types'
import type { DocumentReview, ReviewDraft } from '../../../hooks/use-document-review'
import { noteAnswerSet } from '../../../answer-draft'
import { Composer, type ComposerHandle } from '../composer'
import { useGuestAccess } from '../guests/guest-access'
import { PhotoButton } from '../photos/photo-button'
import { BallLineView, type Side } from './ball-line'
import { answerOutdated, answerRefusalOf, answerSetBy, peopleToMention } from './answer-draft-rules'
import { useReportDraftWritten } from './draft-written'
import { useShareMentioned } from './share-mentioned'
import { CARD_CLOSE, CARD_CLOSE_CLEARANCE, ReviewCard, type CardPlacement } from './review-card'

const holderNamed = (mentions: readonly DraftMention[]): Side | null => {
  const first = mentions.find((mention) => !isAgentMentionId(mention.targetId) && !isGuestId(mention.targetId))
  return first ? { userId: first.targetId, name: first.display } : null
}

export function DraftCard({
  review,
  draft,
  placement,
}: {
  review: DocumentReview
  draft: ReviewDraft
  placement: CardPlacement
}): JSX.Element {
  const t = useTranslations(filesCopy)
  const [holder, setHolder] = useState<Side | null>(null)
  const { photos, text, write, turn } = review.draftWork
  const begun = text()
  const [written, setWritten] = useState(Boolean((begun?.body ?? draft.body)?.trim()))
  const [edited, setEdited] = useState(false)
  const composer = useRef<ComposerHandle | null>(null)
  const card = useRef<HTMLDivElement | null>(null)
  const share = useShareMentioned()
  const guest = useGuestAccess()
  const { piloti } = review
  const answer = draft.answer ?? null
  const hasPhotos = photos.drafts.length > 0
  useReportDraftWritten(review.documentId, hasPhotos || (answer ? edited : written))
  const given = draft.body?.trim() ?? ''
  const askAgent = piloti.available
    ? (body: string) => {
        const region = regionAround(draft)
        if (body) piloti.ask({ text: body, region })
        else piloti.compose(region)
      }
    : undefined
  const onDraftChange = useCallback(
    ({ body, mentions }: { body: string; mentions: readonly DraftMention[] }) => {
      setWritten(body.trim().length > 0)
      setEdited(body.trim() !== given)
      setHolder(holderNamed(mentions))
      write({ body, mentions })
    },
    [given, write]
  )
  const roundPeople = review.round.review?.people
  const people = useMemo(() => peopleToMention(roundPeople ?? [], answer !== null), [answer, roundPeople])
  const raiser = review.me && !isGuestId(review.me) ? review.me : null
  const self = raiser ? { userId: raiser, name: review.room.self?.name ?? '' } : null
  return (
    <ReviewCard placement={placement} testId="review-draft" label={t('review.draftCard')}>
      {placement !== 'docked' && (
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className={CARD_CLOSE}
          aria-label={t('review.discardDraft')}
          data-testid="review-draft-discard"
          onClick={() => review.setDraft(null)}
        >
          <X className="size-4" aria-hidden />
        </Button>
      )}
      <div ref={card} className="px-4 pt-4 pb-3">
        <div className={CARD_CLOSE_CLEARANCE}>
          <Composer
            key={turn}
            bare
            autoFocus
            pickerAnchor={card}
            initialBody={begun?.body ?? draft.body}
            initialMentions={begun?.mentions}
            photos={photos}
            handleRef={composer}
            onDraftChange={onDraftChange}
            testId="review-draft-body"
            placeholder={t(review.canMention ? 'review.composer.body' : 'review.composer.bodyAlone')}
            submitLabel={t('review.composer.add')}
            onEscape={() => review.setDraft(null)}
            describeFailure={(error) => {
              const refusal = answer ? answerRefusalOf(error) : null
              return refusal ? t(refusal) : null
            }}
            onAskAgent={askAgent}
            documentId={review.canMention ? review.documentId : undefined}
            round={guest ? undefined : { people, namesAssignee: !holder }}
            onSubmit={async (body, { mentions, photoIds }) => {
              const shownTo = answer ? [] : await share.confirm(mentions, [])
              const created = await review
                .create({
                  kind: 'defect',
                  body,
                  mentions,
                  assigneeUserId: raiser ? (holder?.userId ?? raiser) : null,
                  dueOn: null,
                  ...(photoIds ? { photoIds } : {}),
                  ...(shownTo.length > 0 ? { sharedWith: shownTo } : {}),
                })
                .catch((error: unknown) => {
                  const set = answer ? answerSetBy(error) : null
                  if (answer && set) noteAnswerSet(answer.messageId, review.documentId, set)
                  if (!answer || !answerOutdated(error)) throw error
                  review.setDraft(null)
                  toast(t('review.answerDraft.versionChanged'))
                  return undefined
                })
              if (created && answer) noteAnswerSet(answer.messageId, review.documentId, { id: created.id, number: created.number })
              return created?.mentions
            }}
          />
        </div>
        {hasPhotos && !written && (
          <p className="text-muted-foreground mt-1.5 text-xs leading-4" role="status" data-testid="review-draft-needs-text">
            {t('review.photos.needsText')}
          </p>
        )}
        <div className="mt-2.5 flex flex-wrap items-center gap-x-2 gap-y-1">
          <div className="-ms-1.5 flex items-center pointer-coarse:-ms-2.5">
            <PhotoButton photos={photos} from="camera" testId="review-draft-camera" />
            <PhotoButton photos={photos} testId="review-draft-photo" />
          </div>
          {self && <BallLineView from={self} to={holder ?? self} ask="fix" me={self} />}
          {share.dialog}
          <Button
            type="button"
            size="sm"
            className="ml-auto"
            disabled={!written || photos.failed}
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
