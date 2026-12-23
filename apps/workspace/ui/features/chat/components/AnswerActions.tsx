'use client'

import { useCallback, useMemo, useRef, useState, useSyncExternalStore, type FC } from 'react'
import { Check, Copy, Info, MapPin, MoreHorizontal, Share } from 'lucide-react'
import { toast } from 'sonner'
import { AnimatePresence, motion, useIconSwapTransition } from '@/components/motion'
import { ActionMenu, type ActionMenuEntry } from '@/components/ui/action-menu'
import { PHONE_QUERY } from '@/hooks/phone-on-its-side'
import { useAnswerFooter } from './agent-response/footer-context'
import { FOCUS_RING } from '@/components/ui/focus-ring'
import { PRESSABLE } from '@/components/ui/press'
import { useMediaQuery } from '@/hooks/use-media-query'
import { useTransientFlag } from '@/hooks/use-transient-flag'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { useTranslations } from '@/i18n'
import { chatCopy } from '@/i18n/namespaces/chat'
import { cn } from '@/lib/utils'
import { copyMarkdownToClipboard } from '@/shared/utils/clipboard-rich'
import { useAnswerData } from '@/shared/components/MarkdownRenderer/answer-block-context'
import type { StripOptions } from '@/lib/text/answer-directives'
import { viewCardLabels } from '@/lib/text/card-markers'
import {
  answerMarkdown,
  answerMarkdownWithSources,
  hasCopyableSources,
  type AnswerSourceLabels,
} from '../lib/answer-markdown'
import { useCitationStyles } from '../hooks/use-citation-styles'
import { answerDocuments, type CitationRef, type CitedDocument } from '../lib/citations'
import { answerShareUrl, canShareNatively, shareAnswer } from '../lib/share-answer'
import { CitationFormatItems, CopiedAnnouncement, useCopyCitations } from './CopyCitation'
import { answerDocumentOf } from '@/shared/cards/answer-places'
import type { AnswerCard } from '@/shared/cards/schemas'
import { useAnswerAsAnnotation, useWordsAnswered } from '../hooks/use-answer-as-annotation'
import { useKeepAnswer } from '../hooks/use-keep-answer'
import { isConversationOnServer } from '../conversation-on-server'
import { questionOf } from '../lib/question-of'
import { KeepAnswerButton, PickPageForAnswer } from './KeepAnswerButton'

export interface AnswerActionsProps {
  content: string
  body: string
  /** The short answer shown above the text. */
  lead?: string
  documents: CitedDocument[]
  cards?: readonly (AnswerCard | undefined)[]
  conversationId?: string | null
  messageId?: string
  projectId?: string | null
  className?: string
  pending?: boolean
}

type Copied = 'plain' | 'withSources' | null

const actionButton = cn(
  'inline-flex size-6 items-center justify-center rounded-control pointer-coarse:size-11',
  'text-muted-foreground',
  PRESSABLE,
  'hover:bg-hover hover:text-foreground',
  FOCUS_RING
)

const wordButton = cn(
  'inline-flex h-6 items-center gap-1 whitespace-nowrap rounded-control px-1.5 text-xs font-medium pointer-coarse:h-11 pointer-coarse:px-3',
  'text-muted-foreground',
  PRESSABLE,
  'hover:bg-hover hover:text-foreground',
  FOCUS_RING
)

const noopSubscribe = (): (() => void) => () => {}

function useNativeShare(): boolean {
  const hasShare = useSyncExternalStore(noopSubscribe, () => canShareNatively(), () => false)
  const touch = useMediaQuery('(pointer: coarse)')
  return hasShare && touch
}

export const AnswerActions: FC<AnswerActionsProps> = ({
  content,
  body,
  lead,
  documents,
  cards,
  conversationId,
  messageId,
  projectId = null,
  className,
  pending = false,
}) => {
  const t = useTranslations(chatCopy)
  const phone = useMediaQuery(PHONE_QUERY)
  const footer = useAnswerFooter()
  const swap = useIconSwapTransition()
  const [copiedOn, raiseCopied] = useTransientFlag()
  const [copiedWhich, setCopiedWhich] = useState<Copied>(null)
  const copied = copiedOn ? copiedWhich : null
  const { project } = useAnswerData()
  const strip = useMemo(
    (): StripOptions => ({ projectValue: (key) => (project ? project(key).text : null) }),
    [project]
  )
  const cardLabel = useMemo(() => viewCardLabels(cards), [cards])

  const copy = useCallback(
    async (text: string, which: Exclude<Copied, null>): Promise<void> => {
      if (!text.trim()) return
      try {
        await copyMarkdownToClipboard(text)
        setCopiedWhich(which)
        raiseCopied()
      } catch {
        toast.error(t('answerActions.copyFailed'))
      }
    },
    [t, raiseCopied]
  )

  const styles = useCitationStyles()
  const sourceLabels = useMemo(
    (): AnswerSourceLabels => ({
      heading: t('answerActions.sourcesHeading'),
      untitled: t('answerActions.untitledSource'),
      styles,
    }),
    [t, styles]
  )

  const handleCopyAnswer = useCallback((): void => {
    void copy(answerMarkdown(content, strip, cardLabel, { documents, labels: sourceLabels }), 'plain')
  }, [copy, content, strip, cardLabel, documents, sourceLabels])

  const handleCopyWithSources = useCallback((): void => {
    void copy(
      answerMarkdownWithSources(body, documents, sourceLabels, strip, cardLabel),
      'withSources'
    )
  }, [copy, body, documents, sourceLabels, strip, cardLabel])

  const withSources = hasCopyableSources(documents)
  const citationRefs = useMemo(
    (): CitationRef[] => answerDocuments(documents).map((document) => ({ document })),
    [documents]
  )
  const nativeShare = useNativeShare()

  const handleShare = useCallback(async (): Promise<void> => {
    const text = withSources
      ? answerMarkdownWithSources(body, documents, sourceLabels, strip, cardLabel)
      : answerMarkdown(content, strip, cardLabel, { documents, labels: sourceLabels })
    if (!text.trim()) return
    const outcome = await shareAnswer(
      {
        title: t('answerActions.shareTitle'),
        text,
        url: answerShareUrl(conversationId, window.location),
      },
      copyMarkdownToClipboard
    )
    if (outcome === 'copied') {
      setCopiedWhich(withSources ? 'withSources' : 'plain')
      raiseCopied()
    } else if (outcome === 'failed') {
      toast.error(t('answerActions.copyFailed'))
    }
  }, [withSources, body, documents, sourceLabels, content, strip, cardLabel, t, conversationId, raiseCopied])
  const answerDocumentId = useMemo(() => answerDocumentOf(cards), [cards])
  const asAnnotation = useAnswerAsAnnotation({ conversationId, messageId, documentId: answerDocumentId, projectId, words: useWordsAnswered(messageId) })
  const asAnnotationLabel =
    asAnnotation.setAs === null ? t('answerActions.asAnnotation') : t('answerActions.asAnnotationIsSet', { number: asAnnotation.setAs })
  const more = useRef<HTMLButtonElement>(null)
  const keep = useKeepAnswer({
    messageId: content.trim() ? messageId : undefined,
    projectId,
    answer: () => ({
      question: messageId ? questionOf(messageId) : null,
      lead,
      body,
      cards,
      documents,
      sourceLabels,
      strip,
      place: { conversationId: conversationId && isConversationOnServer(conversationId) ? conversationId : null, projectId },
    }),
  })
  const showPlainCopy = !withSources
  const copyLabel = copied === 'plain' ? t('answerActions.copied') : t('answerActions.copy')
  const citations = useCopyCitations(citationRefs)
  const menuCopied = copied !== null || citations.copied
  const copyMenuLabel = menuCopied ? t('answerActions.copied') : t('answerActions.copyMenu')

  const moreEntries: ActionMenuEntry[] = []
  if (phone) {
    if (nativeShare) {
      moreEntries.push({ type: 'item', id: 'share', label: t('answerActions.share'), icon: Share, onSelect: () => void handleShare(), testId: 'answer-share', attr: 'answer-share' })
    }
    if (keep.offered) moreEntries.push(...keep.entries)
    if (asAnnotation.offered) {
      moreEntries.push({ type: 'item', id: 'annotation', label: asAnnotationLabel, icon: MapPin, disabled: asAnnotation.busy, movesFocus: true, onSelect: () => void asAnnotation.open(), testId: 'answer-as-annotation', attr: 'answer-as-annotation' })
    }
    if (footer?.details) {
      moreEntries.push({ type: 'item', id: 'details', label: t('answerDetails.trigger'), icon: Info, movesFocus: true, onSelect: () => footer.send({ type: 'open', panel: 'details' }), testId: 'answer-details-open', attr: 'answer-details-trigger' })
    }
  }

  return (
    <div
      className={cn(
        'phone:gap-0 flex flex-wrap items-center justify-end gap-0.5 transition-opacity duration-base ease-out motion-reduce:transition-none',
        pending && 'opacity-0',
        className
      )}
      inert={pending}
      aria-hidden={pending || undefined}
      data-testid="answer-actions"
    >
      {showPlainCopy && (
        <Tooltip>
          <TooltipTrigger asChild>
            <button data-attr="chat-copy-answer"
              type="button"
              onClick={handleCopyAnswer}
              aria-label={copyLabel}
              className={actionButton}
            >
              <AnimatePresence mode="popLayout" initial={false}>
                <motion.span
                  key={copied === 'plain' ? 'check' : 'copy'}
                  initial={{ opacity: 0, scale: 0.6 }}
                  animate={{ opacity: 1, scale: 1, transition: swap.enter }}
                  exit={{ opacity: 0, scale: 0.6, transition: swap.exit }}
                  className="inline-flex"
                  aria-hidden="true"
                >
                  {copied === 'plain' ? (
                    <Check className="size-3.5 pointer-coarse:size-4" aria-hidden="true" />
                  ) : (
                    <Copy className="size-3.5 pointer-coarse:size-4" aria-hidden="true" />
                  )}
                </motion.span>
              </AnimatePresence>
            </button>
          </TooltipTrigger>
          <TooltipContent>{copyLabel}</TooltipContent>
        </Tooltip>
      )}
      {withSources && (
        <DropdownMenu>
          <Tooltip>
            <TooltipTrigger asChild>
              <DropdownMenuTrigger asChild>
                <button
                  data-attr="chat-copy-menu"
                  type="button"
                  aria-label={copyMenuLabel}
                  className={actionButton}
                >
                  <AnimatePresence mode="popLayout" initial={false}>
                    <motion.span
                      key={menuCopied ? 'check' : 'copy'}
                      initial={{ opacity: 0, scale: 0.6 }}
                      animate={{ opacity: 1, scale: 1, transition: swap.enter }}
                      exit={{ opacity: 0, scale: 0.6, transition: swap.exit }}
                      className="inline-flex"
                      aria-hidden="true"
                    >
                      {menuCopied ? (
                        <Check className="size-3.5 pointer-coarse:size-4" aria-hidden="true" />
                      ) : (
                        <Copy className="size-3.5 pointer-coarse:size-4" aria-hidden="true" />
                      )}
                    </motion.span>
                  </AnimatePresence>
                </button>
              </DropdownMenuTrigger>
            </TooltipTrigger>
            <TooltipContent>{copyMenuLabel}</TooltipContent>
          </Tooltip>
          <DropdownMenuContent align="end" className="w-64">
            <DropdownMenuItem data-attr="chat-copy-with-sources" onSelect={handleCopyWithSources}>
              {t('answerActions.copyMenuWithSources')}
            </DropdownMenuItem>
            <DropdownMenuItem data-attr="chat-copy-answer" onSelect={handleCopyAnswer}>
              {t('answerActions.copyMenuPlain')}
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <CitationFormatItems onPick={(format) => void citations.copy(format)} />
          </DropdownMenuContent>
          <CopiedAnnouncement copied={menuCopied} />
        </DropdownMenu>
      )}
      {!phone && keep.offered && <KeepAnswerButton keep={keep} projectId={projectId} iconClassName={actionButton} wordClassName={wordButton} />}
      {!phone && nativeShare && (
        <button data-attr="answer-share"
          type="button"
          onClick={() => void handleShare()}
          aria-label={t('answerActions.share')}
          data-testid="answer-share"
          className={actionButton}
        >
          <Share className="size-3.5 pointer-coarse:size-4" aria-hidden="true" />
        </button>
      )}
      {!phone && asAnnotation.offered && (
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              data-attr="answer-as-annotation"
              data-testid="answer-as-annotation"
              type="button"
              onClick={() => void asAnnotation.open()}
              disabled={asAnnotation.busy}
              aria-busy={asAnnotation.busy || undefined}
              className={cn(wordButton, asAnnotation.busy && 'cursor-progress opacity-50')}
            >
              {asAnnotation.setAs !== null && <Check className="size-3.5" aria-hidden="true" />}
              {asAnnotationLabel}
            </button>
          </TooltipTrigger>
          <TooltipContent className="max-w-56">{t('answerActions.asAnnotationHint')}</TooltipContent>
        </Tooltip>
      )}
      {moreEntries.length > 0 && (
        <ActionMenu
          mode="dropdown"
          entries={moreEntries}
          trigger={
            <button
              ref={more}
              data-attr="answer-more"
              data-testid="answer-more"
              type="button"
              aria-label={t(footer?.details?.needsAttention ? 'answerActions.moreAttention' : 'answerActions.more')}
              className={cn(actionButton, 'relative')}
            >
              <MoreHorizontal className="size-3.5 pointer-coarse:size-4" aria-hidden="true" />
              {footer?.details?.needsAttention && (
                <span
                  aria-hidden="true"
                  data-testid="answer-more-attention"
                  className="text-feedback-warning absolute top-2.5 right-2.5 size-1.5 rounded-full bg-current"
                />
              )}
            </button>
          }
        />
      )}
      {phone && keep.offered && <PickPageForAnswer keep={keep} nearProjectId={projectId} opener={more} />}
    </div>
  )
}
