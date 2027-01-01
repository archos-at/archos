'use client'

import { useCallback, useEffect, useMemo, useRef, useState, type JSX, type KeyboardEvent, type MutableRefObject, type RefObject } from 'react'
import { ArrowUp, Check, Plus } from 'lucide-react'
import { BrandMarkIcon } from '@/components/ui/brand-mark-icon'
import { Arrival } from '@/components/motion/height-arrival'
import { Button } from '@/components/ui/button'
import { FieldError } from '@/components/ui/field'
import { Popover, PopoverAnchor, PopoverContent } from '@/components/ui/popover'
import {
  MentionPicker,
  type MentionPickerAria,
  type MentionPickerHandle,
} from '@/features/collaboration/components/MentionPicker'
import {
  findMentionQuery,
  insertMention,
  reconcileMentions,
  splitMentionSegments,
  type DraftMention,
  type MentionQuery,
} from '@/lib/mentions/mention-text'
import { useTranslations } from '@/i18n'
import { collaborationCopy } from '@/i18n/namespaces/collaboration'
import { filesCopy } from '@/i18n/namespaces/files'
import { AnnotationRequestError } from '@/lib/annotations/client'
import { MAX_ANNOTATION_BODY, type MarkMention } from '@/lib/annotations/types'
import { MAX_MENTIONS_PER_MESSAGE } from '@/lib/limits/catalog'
import { AGENT_MENTION_ID, isAgentMentionId, MENTION_ERROR_REASONS, type MentionCandidate } from '@/lib/mentions/types'
import { cn } from '@/lib/utils'
import type { AnnotationPhotos } from '../../hooks/use-annotation-photos'
import { useMentionablePeople } from '../../hooks/use-mentionable-people'
import { reviewMentions } from '../../lib/review-mentions'
import { isGuestId, type ReviewPersonView } from '@/lib/drawing-reviews/wire'
import { DraftPhotos, usePhotoDrop } from './photos/draft-photos'
import { PhotoButton } from './photos/photo-button'

export interface ComposerSend {
  piloti: boolean
  mentions: MarkMention[]
  photoIds?: string[]
}

/** What a form around a bare composer drives: its own button sends what is written. */
export interface ComposerHandle {
  submit: () => Promise<void>
}

function withoutMention(text: string, mentions: readonly DraftMention[], isTarget: (targetId: string) => boolean): string {
  const segments = splitMentionSegments(text, mentions)
  let out = ''
  let dropSpace = false
  for (const segment of segments) {
    if (segment.kind === 'mention' && isTarget(segment.targetId)) {
      dropSpace = true
      continue
    }
    out += dropSpace ? segment.text.replace(/^ /, '') : segment.text
    dropSpace = false
  }
  return out
}

export class SendHeldBack extends Error {}

const keepFocusInField = (event: { preventDefault: () => void }): void => event.preventDefault()

const OWN_ESCAPE = 'data-own-escape'
export const hasOwnEscape = (target: EventTarget | null): boolean => target instanceof Element && target.closest(`[${OWN_ESCAPE}]`) !== null

const PICKER_EDGE = { top: 8, bottom: 8, left: 0, right: 0 }
const PICKER_HEIGHT = 'max-h-[min(16rem,var(--radix-popover-content-available-height,16rem))]'

export function Composer({
  placeholder,
  submitLabel,
  autoFocus,
  onSubmit,
  onEscape,
  onAskAgent,
  mentionAgent,
  documentId,
  pickerSide = 'below',
  pickerAnchor,
  maxLength = MAX_ANNOTATION_BODY,
  initialBody = '',
  initialMentions,
  describeFailure,
  testId,
  bare = false,
  handleRef,
  onDraftChange,
  photos,
  round,
}: {
  placeholder: string
  submitLabel: string
  autoFocus?: boolean
  onSubmit: (body: string, options: ComposerSend) => Promise<readonly MarkMention[] | void>
  onEscape?: (wordsChanged: boolean) => void
  onAskAgent?: (body: string) => void
  mentionAgent?: boolean
  documentId?: string
  pickerSide?: 'above' | 'below'
  pickerAnchor?: RefObject<HTMLElement | null>
  maxLength?: number
  initialBody?: string
  initialMentions?: readonly MarkMention[]
  describeFailure?: (error: unknown) => string | null
  testId: string
  /** Without its bubble and its send button: a form around it has the button, through `handleRef`. */
  bare?: boolean
  handleRef?: MutableRefObject<ComposerHandle | null>
  onDraftChange?: (draft: { body: string; mentions: readonly DraftMention[] }) => void
  /** Photos for this message: shown under it, pasted or dropped onto it; a bare composer's form puts the `PhotoButton`. */
  photos?: AnnotationPhotos
  round?: { people: readonly ReviewPersonView[]; namesAssignee: boolean }
}): JSX.Element {
  const t = useTranslations(filesCopy)
  const tCollab = useTranslations(collaborationCopy)
  const agentName = tCollab('mentions.picker.agentName')
  const [body, setBody] = useState(initialBody)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState<string | null>(null)
  const [picked, setPicked] = useState<DraftMention[]>(() => reconcileMentions(initialBody, [...(initialMentions ?? [])]))
  const [query, setQuery] = useState<MentionQuery | null>(null)
  const [dismissed, setDismissed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [aria, setAria] = useState<MentionPickerAria>({ listboxId: null, activeOptionId: null })
  const [untold, setUntold] = useState<string[]>([])
  const ref = useRef<HTMLTextAreaElement | null>(null)
  const fieldRef = useRef<HTMLDivElement | null>(null)
  const pickerRef = useRef<MentionPickerHandle>(null)
  const pendingCaret = useRef<number | null>(autoFocus && initialBody ? initialBody.length : null)
  const { people, loading, failed: peopleFailed } = useMentionablePeople(documentId ?? null, attempt)
  const byRound = !documentId && Boolean(round?.namesAssignee) && (round?.people ?? []).some((person) => !isGuestId(person.personId))
  const mentionsOn = Boolean(mentionAgent || documentId || byRound)
  if (!mentionsOn && query !== null) setQuery(null)
  const drop = usePhotoDrop(photos)

  useEffect(() => {
    if (!autoFocus) return
    const focusField = (): void => ref.current?.focus({ preventScroll: true })
    focusField()
    const onceOpeningMenuClosed = requestAnimationFrame(focusField)
    return () => cancelAnimationFrame(onceOpeningMenuClosed)
  }, [autoFocus])

  useEffect(() => {
    const node = ref.current
    if (!node) return
    node.style.height = '0px'
    node.style.height = `${Math.min(node.scrollHeight, 144)}px`
    const caret = pendingCaret.current
    if (caret === null) return
    pendingCaret.current = null
    node.focus({ preventScroll: true })
    node.setSelectionRange(caret, caret)
  }, [body])

  const agentCandidate = useMemo<MentionCandidate | null>(
    () =>
      mentionAgent
        ? {
            targetId: AGENT_MENTION_ID,
            person: { userId: AGENT_MENTION_ID, name: agentName, email: null, profilePictureUrl: null },
            isAgent: true,
            isParticipant: true,
            needsInvite: false,
          }
        : null,
    [mentionAgent, agentName]
  )
  const inReview = useMemo(
    () =>
      round && (documentId || byRound)
        ? reviewMentions(
            { agent: agentCandidate, directory: documentId ? people : null, round: round.people, namesAssignee: round.namesAssignee },
            {
              agentHere: t('review.mentions.agentHere'),
              becomesAssignee: t('review.mentions.becomesAssignee'),
              viaLink: t('review.mentions.viaLink'),
              role: (role) => t(`review.balls.does.${role}`),
            }
          )
        : null,
    [round, documentId, byRound, agentCandidate, people, t]
  )
  const candidates = useMemo<MentionCandidate[]>(
    () =>
      inReview?.candidates ?? [
        ...(agentCandidate ? [agentCandidate] : []),
        ...people.map((person) => ({ targetId: person.userId, person, isAgent: false, isParticipant: false, needsInvite: false })),
      ],
    [inReview, agentCandidate, people]
  )
  const standing = useMemo(() => reconcileMentions(body, picked), [body, picked])
  const agentMentioned = standing.some((mention) => isAgentMentionId(mention.targetId))
  const pickerOpen = mentionsOn && query !== null && !dismissed

  const syncQuery = (text: string, caret: number | null) => {
    if (!mentionsOn) return
    const next = caret === null ? null : findMentionQuery(text, caret)
    if (next && (!query || query.start !== next.start)) setAttempt((count) => count + 1)
    setQuery(next)
    if (!next) setDismissed(false)
  }

  const change = (text: string, caret: number | null) => {
    setBody(text)
    setPicked((current) => reconcileMentions(text, current))
    setUntold([])
    syncQuery(text, caret)
  }

  const select = useCallback(
    (candidate: MentionCandidate) => {
      if (!query) return
      const display = candidate.isAgent ? agentName : candidate.person.name
      const next = insertMention(body, query, display)
      pendingCaret.current = next.caret
      setBody(next.text)
      setPicked((current) => [...current, { targetId: candidate.targetId, display }])
      setQuery(null)
      setDismissed(false)
    },
    [agentName, body, query]
  )

  const toggleAgent = () => {
    if (agentMentioned) {
      const text = withoutMention(body, picked, isAgentMentionId)
      setBody(text)
      setPicked((current) => reconcileMentions(text, current))
    } else {
      const token = `@${agentName} `
      pendingCaret.current = token.length + body.length
      setBody(`${token}${body}`)
      setPicked((current) => [...current, { targetId: AGENT_MENTION_ID, display: agentName }])
    }
    ref.current?.focus()
  }

  const submit = async () => {
    const text = body.trim()
    if (!text || busy) return
    const sent = reconcileMentions(text, picked)
    const mentions = [...new Map(sent.map((mention) => [mention.targetId, mention])).values()]
    if (mentions.length > MAX_MENTIONS_PER_MESSAGE) {
      setFailed(t('review.mentions.tooMany', { max: MAX_MENTIONS_PER_MESSAGE }))
      return
    }
    if (photos?.uploading) {
      setFailed(t('review.photos.wait'))
      return
    }
    if (photos?.failed) return
    setBusy(true)
    setFailed(null)
    const photoIds = photos?.take() ?? []
    try {
      const kept = await onSubmit(body, {
        piloti: sent.some((mention) => isAgentMentionId(mention.targetId)),
        mentions,
        ...(photoIds.length > 0 ? { photoIds } : {}),
      })
      photos?.settle(true)
      setBody('')
      setPicked([])
      setQuery(null)
      const keptIds = kept ? new Set(kept.map((mention) => mention.targetId)) : null
      setUntold(
        keptIds
          ? mentions
              .filter((mention) => !isAgentMentionId(mention.targetId) && !keptIds.has(mention.targetId))
              .map((mention) => mention.display)
          : []
      )
    } catch (error) {
      photos?.settle(false, error)
      if (error instanceof SendHeldBack) return
      const rateLimited = error instanceof AnnotationRequestError && error.reason === MENTION_ERROR_REASONS.rateLimited
      setFailed(
        rateLimited
          ? tCollab('mentions.errors.rateLimited')
          : (describeFailure?.(error) ?? t('review.sendFailed'))
      )
    } finally {
      setBusy(false)
    }
  }

  if (handleRef) handleRef.current = { submit }

  useEffect(() => {
    onDraftChange?.({ body, mentions: standing })
  }, [body, standing, onDraftChange])

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.nativeEvent.isComposing) return
    if (pickerOpen) {
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault()
        pickerRef.current?.move(event.key === 'ArrowDown' ? 1 : -1)
        return
      }
      if (event.key === 'Tab' || (event.key === 'Enter' && !event.shiftKey)) {
        event.preventDefault()
        if (pickerRef.current?.selectActive()) return
        setDismissed(true)
        if (event.key === 'Enter') void submit()
        return
      }
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        setDismissed(true)
        return
      }
    }
    if (event.key === 'Enter' && (event.metaKey || event.ctrlKey) && onAskAgent) {
      event.preventDefault()
      onAskAgent(body.trim())
      return
    }
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault()
      void submit()
    }
    if (event.key === 'Escape' && onEscape) {
      event.stopPropagation()
      onEscape(body.trim() !== initialBody.trim())
    }
  }

  const agentButton = onAskAgent ? (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      className="size-6 shrink-0 rounded-full [&_svg]:size-3.5"
      aria-label={t('review.piloti.ask')}
      title={`${t('review.piloti.ask')} (⌘↵)`}
      data-testid={`${testId}-piloti`}
      onClick={() => onAskAgent(body.trim())}
    >
      <BrandMarkIcon aria-hidden />
    </Button>
  ) : mentionAgent ? (
    <Button
      type="button"
      variant="secondary"
      size="sm"
      className={cn('h-6 shrink-0 gap-1 rounded-full ps-1.5 pe-2 text-xs pointer-coarse:h-11 [&_svg]:size-3', agentMentioned && 'bg-selected hover:bg-selected')}
      aria-pressed={agentMentioned}
      title={t('review.piloti.mentionHint')}
      data-testid={`${testId}-mention`}
      onClick={toggleAgent}
    >
      {agentMentioned ? <Check aria-hidden /> : <Plus aria-hidden />}
      <span>{`@${agentName}`}</span>
    </Button>
  ) : null

  const field = (
    <div
      ref={fieldRef}
      data-composer={bare ? undefined : ''}
      className={cn(
        !bare && 'scroll-my-3 bg-input-background focus-within:border-foreground/40 rounded-bubble border px-2.5 py-1.5 transition-colors duration-quick ease-out',
        !bare && drop.dragging && 'border-foreground/40'
      )}
    >
      <div className={cn('flex items-end gap-1.5', !bare && 'pointer-coarse:flex-wrap pointer-coarse:justify-end')}>
        <textarea
          ref={ref}
          data-testid={testId}
          {...{ [OWN_ESCAPE]: pickerOpen || (onEscape && (body.trim() !== '' || initialBody !== '')) ? '' : undefined }}
          aria-label={placeholder}
          role={pickerOpen ? 'combobox' : undefined}
          aria-autocomplete={pickerOpen ? 'list' : undefined}
          aria-expanded={pickerOpen ? true : undefined}
          aria-haspopup={pickerOpen ? 'listbox' : undefined}
          aria-controls={pickerOpen ? (aria.listboxId ?? undefined) : undefined}
          aria-activedescendant={pickerOpen ? (aria.activeOptionId ?? undefined) : undefined}
          rows={1}
          value={body}
          maxLength={maxLength}
          placeholder={placeholder}
          onChange={(event) => change(event.target.value, event.target.selectionStart)}
          onSelect={(event) => syncQuery(event.currentTarget.value, event.currentTarget.selectionStart)}
          onBlur={() => setQuery(null)}
          onKeyDown={onKeyDown}
          enterKeyHint="send"
          className={cn(
            'placeholder:text-muted-foreground min-h-6 flex-1 resize-none border-0 bg-transparent py-0.5 shadow-none outline-none! ring-0 focus-visible:ring-0 pointer-coarse:min-h-11 pointer-coarse:py-2.5 pointer-coarse:text-base',
            bare ? 'px-0 text-[15px] leading-6' : 'text-[13px] leading-5 pointer-coarse:min-w-0 pointer-coarse:basis-60'
          )}
        />
        {!bare && photos && <PhotoButton photos={photos} className="size-6 rounded-full pointer-coarse:size-11" testId={`${testId}-photo`} />}
        {!bare && agentButton}
        {!bare && (
          <Button
            type="button"
            size="icon"
            className="size-6 shrink-0 rounded-full pointer-coarse:size-11 [&_svg]:size-3.5 pointer-coarse:[&_svg]:size-4"
            disabled={!body.trim() || busy || photos?.uploading || photos?.failed}
            aria-label={submitLabel}
            title={`${submitLabel} (Enter)`}
            data-testid={`${testId}-send`}
            onPointerDown={(event) => event.preventDefault()}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => void submit()}
          >
            <ArrowUp aria-hidden />
          </Button>
        )}
      </div>
    </div>
  )

  return (
    <div className={cn('relative', bare && drop.dragging && 'outline-border outline-1 outline-offset-4 outline-dashed')} {...drop.handlers}>
      <Popover
        open={pickerOpen}
        onOpenChange={(open) => {
          if (!open) setDismissed(true)
        }}
      >
        {pickerAnchor ? (
          <>
            <PopoverAnchor virtualRef={pickerAnchor} />
            {field}
          </>
        ) : (
          <PopoverAnchor asChild>{field}</PopoverAnchor>
        )}
        <PopoverContent
          anchoredOnPhone
          side={pickerSide === 'above' ? 'top' : 'bottom'}
          align="start"
          sideOffset={4}
          avoidCollisions
          collisionPadding={PICKER_EDGE}
          data-testid={`${testId}-picker`}
          className="w-[var(--radix-popover-trigger-width)] border-0 bg-transparent p-0 shadow-none"
          onOpenAutoFocus={keepFocusInField}
          onCloseAutoFocus={keepFocusInField}
          onFocusOutside={keepFocusInField}
          onPointerDown={keepFocusInField}
          onMouseDown={keepFocusInField}
          onInteractOutside={(event) => {
            if (event.target instanceof Node && fieldRef.current?.contains(event.target)) event.preventDefault()
          }}
        >
          <MentionPicker
            ref={pickerRef}
            query={query?.query ?? ''}
            candidates={candidates}
            canInvite={false}
            loading={loading && candidates.length === 0}
            onSelect={select}
            onAriaChange={setAria}
            othersHeading={t(inReview ? 'review.mentions.external' : 'review.mentions.othersHeading')}
            {...(inReview
              ? {
                  participantsHeading: t('review.mentions.office'),
                  agentAmongParticipants: true,
                  secondaryOf: inReview.secondaryOf,
                  footnote: inReview.external ? t('review.mentions.externalNote') : undefined,
                }
              : {})}
            noResultsHint={t('review.mentions.noResultsHint')}
            notice={peopleFailed ? t('review.mentions.peopleFailed') : undefined}
            instant
            className={PICKER_HEIGHT}
          />
        </PopoverContent>
      </Popover>
      {untold.length > 0 && (
        <p className="text-muted-foreground mt-1 text-[11px] leading-4" role="status" data-testid={`${testId}-untold`}>
          {untold.length === 1
            ? t('review.mentions.untoldOne', { name: untold[0] })
            : t('review.mentions.untoldMany', { names: untold.join(', ') })}
        </p>
      )}
      {photos && <DraftPhotos photos={photos} testId={`${testId}-photos`} />}
      <Arrival>
        {failed && <FieldError className="mt-1">{failed}</FieldError>}
      </Arrival>
    </div>
  )
}
