'use client'

import { type FC } from 'react'

import { HeightExpand } from '@/components/motion/height-arrival'
import { cn } from '@/lib/utils'
import { MarkdownRenderer } from '@/shared/components/MarkdownRenderer'
import { MarkdownSlotProvider } from '@/shared/components/MarkdownRenderer/slot-context'
import { nearestCitationTapFrame } from '../hooks/use-nearest-citation-tap'
import { AnswerCitations } from './AnswerCitations'
import { DiagramFilingProvider } from '@/features/diagrams/diagram-filing-context'
import { NestedMarkdownPluginsProvider } from '@/shared/components/MarkdownRenderer/nested-plugins-context'
import { AnswerSourcesRow } from './AnswerSourcesRow'
import { AnswerOutline } from './AnswerOutline'
import { FindingsMatrix } from './FindingsMatrix'
import { CardSlotLiveProvider } from './CardSlotArrival'
import { AgentAuthoredMarkdown } from '@/shared/components/MarkdownRenderer/agent-authored-context'
import { AnswerDataProvider } from '@/shared/components/MarkdownRenderer/answer-block-context'
import { AnswerProjectStrip } from '@/shared/components/MarkdownRenderer/project-binding'
import { LookupFoundNothingNote } from './agent-response/answer-notes'
import { AnswerInModel } from './agent-response/answer-in-model'
import { proposesModelChange } from '@/shared/cards/model-change'
import { AnswerFooter } from './agent-response/answer-footer'
import { StreamingCaret } from './agent-response/answer-role'
import { proseClass } from './agent-response/answer-prose'
import { AgentResponseProps } from './agent-response/agent-response-props'
import { useAgentResponseController } from './agent-response/use-agent-response-controller'
import { memo } from 'react'

const AgentResponseComponent: FC<AgentResponseProps> = (props) => {
  const controller = useAgentResponseController(props)

  if (controller.hidden) return null

  if (controller.variant === 'inline') {
    return (
      <AgentAuthoredMarkdown>
      <AnswerDataProvider value={controller.answerData}>
        <DiagramFilingProvider target={controller.diagramFilingTarget}>
          <NestedMarkdownPluginsProvider plugins={controller.nestedPlugins}>
            <AnswerCitations
              documents={controller.documents}
              anchorPrefix={controller.anchorPrefix}
              resolveFileReference={controller.fileReferences.resolve}
            >
              <div
                ref={controller.frameRef}
                {...nearestCitationTapFrame}
                className={cn(
                  'flex w-full flex-col gap-2 overflow-hidden break-words',
                  controller.dimmed
                )}
                aria-busy={controller.live || undefined}
                data-testid={controller.failed ? 'answer-failed' : undefined}
                lang="de"
              >
                {controller.leadingCards}
                {/* The answer's masthead — verdict/topic and/or summary, flat above the prose. */}
                {controller.masthead}
                {controller.stripAbove && <AnswerProjectStrip keys={controller.stripKeys} />}
                {controller.findings && (
                  <FindingsMatrix
                    findings={controller.findings}
                    anchorPrefix={controller.anchorPrefix}
                    previous={controller.previousFindings}
                  />
                )}
                {/* Response Content rendered as markdown, the streaming caret after
            its last word. Cards the answer placed with a marker are spliced
            into this body. */}
                {controller.retractionLine}
                {controller.viewerActionRow}
                {controller.placeDialog}
                <CardSlotLiveProvider value={controller.live}>
                  <MarkdownSlotProvider render={controller.renderCardSlot}>
                    <div
                      ref={controller.proseRef}
                      id={controller.textId}
                      hidden={controller.textHidden}
                      className={proseClass(controller.ledeClass)}
                      data-answer-excerpt-source={controller.excerptSourceId}
                    >
                      <MarkdownRenderer
                        content={controller.body}
                        isStreaming={controller.live}
                        remarkPlugins={controller.markerPlugins}
                        caret={
                          controller.live &&
                          !controller.retracted &&
                          !controller.writingSummary && (
                            <StreamingCaret
                              fading={controller.finishing}
                              idle={controller.paced.idle}
                            />
                          )
                        }
                      />
                    </div>
                  </MarkdownSlotProvider>
                </CardSlotLiveProvider>

                {controller.stoppedMarker}
                {/* What arrives below the prose: never before it, since an answer
            that opens with three diagrams has pushed itself below the fold. */}
                {controller.lateBlocks}

                {/* "Belegt durch": provenance chips for sources this answer carries */}
                <LookupFoundNothingNote show={controller.lookupFoundNothing === true} />
                <AnswerSourcesRow
                  documents={controller.documents}
                  anchorPrefix={controller.anchorPrefix}
                  routingDecision={controller.routingDecision}
                  isStreaming={controller.live || controller.cutShort}
                />

                {/* No copy actions here, deliberately. This variant is the box-less
            rendering used INSIDE another container (the thinking process, the
            dev turn surfaces) — it has no consolidated meta row, so the buttons
            would land as one more loose element in a stack that already ends in
            chips, thumbs and a timestamp. And it never renders a delivered
            answer in the thread: ChatArea always uses the default variant, so
            every answer a reader would paste has its buttons on its own card.
            If that changes, <AnswerActions /> drops into the row below. */}
                {controller.reserveMetaRow && (
                  <div
                    className={controller.hasMetaRow ? undefined : 'min-h-6'}
                    aria-hidden={controller.hasMetaRow ? undefined : true}
                  >
                    <AnswerFooter controller={controller} sources={null} withActions={false} />
                  </div>
                )}
              </div>
            </AnswerCitations>
          </NestedMarkdownPluginsProvider>
        </DiagramFilingProvider>
      </AnswerDataProvider>
      </AgentAuthoredMarkdown>
    )
  }

  const sources = (
    <div className="phone:min-w-0 phone:flex-none flex min-w-48 flex-1 empty:hidden">
      <AnswerSourcesRow
        documents={controller.documents}
        anchorPrefix={controller.anchorPrefix}
        routingDecision={controller.routingDecision}
        isStreaming={controller.live || controller.cutShort}
        withDivider={false}
        layout="strip"
      />
    </div>
  )

  return (
    <AgentAuthoredMarkdown>
      <AnswerDataProvider value={controller.answerData}>
      <DiagramFilingProvider target={controller.diagramFilingTarget}>
        <NestedMarkdownPluginsProvider plugins={controller.nestedPlugins}>
          <AnswerCitations
            documents={controller.documents}
            anchorPrefix={controller.anchorPrefix}
            resolveFileReference={controller.fileReferences.resolve}
          >
            {/* Full column width, not a fixed 680px: the answer is the thread's main
        content and reads as a centered column (the width itself is set by the
        list's max-w container), rather than a card hugging the left edge with
        dead space beside it. */}
            {/* No entrance of its own: the thread row owns it, gated on whether
            the answer is arriving or being restored (a CSS entrance here
            replayed on every thread open, switch and reload). */}
            {/* An article named by its kind (Ergebnis, Hinweis, Antwort), busy
            while it arrives, in the answer's language (German) whatever the UI
            locale: hyphenation and a screen reader's voice follow `lang`. The
            name is for a screen reader alone: on screen the card's surface and
            place in the column already say whose turn it is, and the black
            "Ergebnis" tab that used to say it again was the loudest thing in
            the answer (Notion #38, topic 9). Completion is the footer's
            arrival and the Herleitung header's check, so the tab's check went
            with it. */}
            <article
              className="flex w-full flex-col"
              aria-label={controller.kindLabel}
              aria-busy={controller.live || undefined}
              data-testid={controller.failed ? 'answer-failed' : undefined}
              lang="de"
            >
              {/* Shell: subtle surface + hairline + soft shadow, corners clipped. A meta
          reply sits on a quieter muted surface, so the whole card reads as the
          calmer, non-result kind. Both kinds use shadow-sm,
          matching the composer's elevation so the answer never outranks it. */}
              <div
                className={
                  controller.isNote
                    ? 'border-input bg-muted relative overflow-hidden rounded-control border'
                    : 'border-input bg-card relative overflow-hidden rounded-control border'
                }
              >
                {/* Answer body — the hero white surface. It fills the top of the card
            flush (corners clipped by the shell) and is separated from the
            provenance footer by a single hairline, so the whole thing reads as
            one considered object with sections — not a card floating in a tray. */}
                <div
                  ref={controller.frameRef}
                  {...nearestCitationTapFrame}
                  className={cn(
                    'bg-card flex flex-col gap-2 px-4 pt-[18px] pb-[17px] break-words sm:px-[22px]',
                    controller.dimmed
                  )}
                >
                  {controller.leadingCards}
                  {/* The answer's masthead — verdict/topic and/or summary, flat above the prose. */}
                  {controller.masthead}
                  {!props.readOnly && !proposesModelChange(props.cards) && <AnswerInModel answerId={controller.messageId} />}
                  {controller.textToggleBelowModel}
                  {controller.stripAbove && <AnswerProjectStrip keys={controller.stripKeys} />}
                  {controller.findings && (
                    <FindingsMatrix
                      findings={controller.findings}
                      anchorPrefix={controller.anchorPrefix}
                      previous={controller.previousFindings}
                      />
                  )}
                  {/* Response Content rendered as markdown, the streaming caret after
              its last word. Cards the answer placed with a marker are spliced
              into this body. */}
                  {controller.retractionLine}
                  {controller.viewerActionRow}
                  {controller.placeDialog}
                  <AnswerOutline
                    markdown={controller.body}
                    scopeRef={controller.proseRef}
                    enabled={!controller.live && !controller.failed && !controller.retracted && !controller.textHidden}
                  >
                    <CardSlotLiveProvider value={controller.live}>
                      <MarkdownSlotProvider render={controller.renderCardSlot}>
                        <div
                          ref={controller.proseRef}
                          id={controller.textId}
                          hidden={controller.textHidden}
                          className={proseClass(controller.ledeClass)}
                          data-answer-excerpt-source={controller.excerptSourceId}
                        >
                          <MarkdownRenderer
                            content={controller.body}
                            isStreaming={controller.live}
                            remarkPlugins={controller.markerPlugins}
                            caret={
                              controller.live &&
                              !controller.retracted &&
                              !controller.writingSummary && (
                                <StreamingCaret
                                  fading={controller.finishing}
                                  idle={controller.paced.idle}
                                  veil
                                />
                              )
                            }
                          />
                        </div>
                      </MarkdownSlotProvider>
                    </CardSlotLiveProvider>
                  </AnswerOutline>

                  {controller.stoppedMarker}
                  {/* What arrives below the prose: never before it, since an answer
              that opens with three diagrams has pushed itself below the fold. */}
                  {controller.lateBlocks}
                </div>

                {/* Provenance footer — ONE tinted zone under the body's hairline that
            holds the sources block, the copy actions, the memory chip, and a
            single disclosure for everything else (confidence, skills used,
            verification notes, feedback, timestamp). The sources row must not
            draw its own divider here (the body hairline already separates), so
            it takes withDivider={false}. */}
                {/* Hidden while the answer arrives and faded in at the settle.
                Shown, it moved down a line with every line the prose grew
                while it was in view: most of the turn's layout shift (0.18 of
                the 0.20 on the desktop harness). Hidden content does not
                shift, and nothing in it was operable before the settle anyway
                (the actions and feedback are `pending`). Its room is kept
                only below the viewport (`footerReserved`); otherwise it opens
                at the settle. The body's hairline is the footer's top border,
                so a closed footer leaves no second line along the shell's
                own bottom edge. */}
                <HeightExpand
                  open={!controller.live || controller.footerReserved}
                  instant={controller.live}
                >
                  <div
                    className={cn(
                      'duration-base flex flex-col gap-1.5 border-t px-4 py-1.5 phone:py-0.5 transition-opacity ease-out motion-reduce:transition-none sm:px-[22px]',
                      controller.live && controller.mountedLive && 'invisible opacity-0'
                    )}
                    data-testid="answer-footer"
                  >
                    <LookupFoundNothingNote show={controller.lookupFoundNothing === true} />
                    {controller.reserveMetaRow ? (
                      <div
                        className={controller.hasMetaRow ? undefined : 'min-h-6'}
                        aria-hidden={controller.hasMetaRow ? undefined : true}
                      >
                        <AnswerFooter controller={controller} sources={sources} />
                      </div>
                    ) : (
                      sources
                    )}
                  </div>
                </HeightExpand>
                {/* The elevation again, OVER the content: in dark mode it carries
                an inset top highlight, and the full-bleed body painted over the
                shell's own. Its outer shadow is clipped here; the shell's stands. */}
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 rounded-[inherit] shadow-sm"
                />
              </div>
            </article>
          </AnswerCitations>
        </NestedMarkdownPluginsProvider>
      </DiagramFilingProvider>
    </AnswerDataProvider>
    </AgentAuthoredMarkdown>
  )
}

export const AgentResponse = memo(AgentResponseComponent)

AgentResponse.displayName = 'AgentResponse'
