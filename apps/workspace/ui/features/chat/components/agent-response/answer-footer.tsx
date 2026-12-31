'use client'

import { useCallback, useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { useMachine } from '@xstate/react'
import { answerFooterMachine, openPanel } from '../../lib/answer-footer-machine'
import { useAnswerFeedback } from '../../hooks/use-answer-feedback'
import { useChatStore } from '../../store'
import { AnswerFeedbackReasons, AnswerFeedbackThumbs } from '../AnswerFeedback'
import { AnswerSourcesRow } from '../AnswerSourcesRow'
import { CitationSheet } from '../cited-marker'
import { useMediaQuery } from '@/hooks/use-media-query'
import { PHONE_QUERY } from '@/hooks/phone-on-its-side'
import { useTranslations } from '@/i18n'
import { chatCopy } from '@/i18n/namespaces/chat'
import { RetryThoroughButton } from '../RetryThoroughButton'
import { AnswerDetailsBody, AnswerDetailsTrigger, detailsNeedAttention } from './answer-details'
import { AnswerFooterContext } from './footer-context'
import { FooterDrawer } from './footer-drawer'
import type { useAgentResponseController } from './use-agent-response-controller'

type Controller = ReturnType<typeof useAgentResponseController>

export function AnswerFooter({
  controller,
  sources,
}: {
  controller: Controller
  sources: ReactNode
}) {
  const t = useTranslations(chatCopy)
  const phone = useMediaQuery(PHONE_QUERY)
  const root = useRef<HTMLDivElement>(null)
  const [snapshot, send] = useMachine(answerFooterMachine)
  const panel = openPanel(snapshot)
  const drawerId = `answer-footer-drawer-${useId()}`

  const messageId = controller.messageId ?? ''
  const projectId = useChatStore((s) => s.projectId)
  const { state: vote, setFeedback } = useAnswerFeedback(messageId, controller.conversationId, projectId)
  const showVote = controller.hasFeedback && Boolean(controller.messageId)
  const onVerdict = useCallback(
    (verdict: 'up' | 'down' | null) =>
      send(verdict === 'down' ? { type: 'open', panel: 'reasons' } : { type: 'close', panel: 'reasons' }),
    [send]
  )
  useEffect(() => {
    if (vote?.verdict !== 'down') send({ type: 'close', panel: 'reasons' })
  }, [vote?.verdict, send])

  const details = {
    hasConfidence: controller.hasConfidence,
    answerConfidence: controller.answerConfidence,
    answerConfidenceCappedReason: controller.answerConfidenceCappedReason,
    answerConfidenceReason: controller.answerConfidenceReason,
    confidenceCheck: controller.confidenceCheck,
    answerConfidenceVersion: controller.answerConfidenceVersion,
    confidencePending: controller.confidencePending,
    skillsActivated: controller.skillsActivated,
    skillsHidden: controller.skillsHidden,
    researchTruncated: controller.researchTruncated,
    truncationReason: controller.truncationReason,
    degradedReasons: controller.degradedReasons,
    citationsRemoved: controller.citationsRemoved,
    filesNotRead: controller.filesNotRead,
    readSources: controller.readSources,
    hasAnswerSources: controller.hasAnswerSources,
    timestamp: controller.timestamp,
    answerDurationMs: controller.answerDurationMs,
    conversationId: controller.conversationId,
    messageId: controller.messageId,
  }

  const hasDetails = controller.hasDetailsContent
  const needsAttention = detailsNeedAttention(details)
  const [standingSources, setStandingSources] = useState(Number.POSITIVE_INFINITY)
  const footer = useMemo(
    () => ({ panel, send, drawerId, standingSources, setStandingSources, details: hasDetails ? { needsAttention } : undefined }),
    [panel, send, drawerId, standingSources, hasDetails, needsAttention]
  )
  const inSheet = phone && (panel === 'sources' || panel === 'details') ? panel : null
  const inDrawer = inSheet || (panel === 'sources' && standingSources === Number.POSITIVE_INFINITY) ? null : panel
  const returnFocus = (to: 'sources' | 'details'): void =>
    root.current
      ?.querySelector<HTMLElement>(to === 'sources' ? '[data-testid="answer-sources-open"]' : '[data-testid="answer-more"], [data-testid="answer-details-trigger"]')
      ?.focus({ preventScroll: true })

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (event.key === 'Escape' && panel) {
      event.stopPropagation()
      send({ type: 'escape' })
    }
  }

  const actions = controller.answerActions
  const detailsInMenu = phone && Boolean(actions)

  return (
    <AnswerFooterContext.Provider value={footer}>
      <div ref={root} onKeyDown={onKeyDown}>
        <div className="phone:gap-x-1 flex min-h-6 flex-wrap items-center gap-x-2 gap-y-1.5">
          {sources}
          {controller.memoryChip}
          <div
            className="phone:gap-0 phone:[&_button]:touch-target phone:[&_button]:h-9! -mr-[5px] ml-auto flex max-w-full flex-wrap items-center justify-end gap-0.5 pointer-coarse:mr-0"
            data-testid="answer-footer-actions"
          >
            {actions}
            {hasDetails && !detailsInMenu && (
              <AnswerDetailsTrigger
                open={panel === 'details'}
                onToggle={() => send({ type: 'toggle', panel: 'details' })}
                needsAttention={needsAttention}
                controls={drawerId}
              />
            )}
            {showVote && (
              <div className="flex flex-wrap items-center justify-end gap-0.5" data-testid="answer-footer-vote">
                {(actions || hasDetails) && (
                  <span className="phone:hidden bg-border mx-1 h-3.5 w-px" aria-hidden="true" />
                )}
                <AnswerFeedbackThumbs
                  messageId={messageId}
                  state={vote}
                  setFeedback={setFeedback}
                  onVerdict={onVerdict}
                  pending={controller.inert}
                />
              </div>
            )}
          </div>
        </div>
        <div className="flex flex-col @min-[44rem]/chat:flex-row-reverse @min-[44rem]/chat:items-start @min-[44rem]/chat:gap-4" data-testid="answer-footer-below">
          {showVote && !controller.inert && (
            <RetryThoroughButton messageId={messageId} conversationId={controller.conversationId} downVoted={vote?.verdict === 'down'} />
          )}
          <div className="min-w-0 @min-[44rem]/chat:flex-1">
            <FooterDrawer id={drawerId} panel={inDrawer}>
              {(shown) =>
                shown === 'sources' ? (
                  <AnswerSourcesRow documents={controller.documents} layout="list" from={standingSources} />
                ) : shown === 'details' ? (
                  <AnswerDetailsBody {...details} />
                ) : (
                  <AnswerFeedbackReasons messageId={messageId} state={vote} setFeedback={setFeedback} />
                )
              }
            </FooterDrawer>
          </div>
        </div>
        {(['sources', 'details'] as const).map((held) => (
          <CitationSheet
            key={held}
            open={inSheet === held}
            onOpenChange={(open) => !open && send({ type: 'close', panel: held })}
            title={t(held === 'sources' ? 'answerSources.label' : 'answerDetails.trigger')}
            description={t(held === 'sources' ? 'answerSources.sheetDescription' : 'answerDetails.sheetDescription')}
            onReturnFocus={() => returnFocus(held)}
          >
            <div className="min-h-0 overflow-y-auto overscroll-contain pb-2" data-testid={`answer-${held}-sheet`}>
              {held === 'sources' ? (
                <AnswerSourcesRow documents={controller.documents} layout="list" />
              ) : (
                <AnswerDetailsBody {...details} />
              )}
            </div>
          </CitationSheet>
        ))}
      </div>
    </AnswerFooterContext.Provider>
  )
}
