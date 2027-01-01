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
import { splitUnmetCriterion } from '@/lib/tasks/brief'

const AgentResponseComponent: FC<AgentResponseProps> = (props) => {
  const controller = useAgentResponseController(props)

  if (controller.hidden) return null
  const { note: unmetCriterion, rest: body } = splitUnmetCriterion(controller.body)

  const sources = (
    <div className="phone:min-w-0 phone:flex-none flex min-w-48 flex-1 empty:hidden">
      <AnswerSourcesRow
        documents={controller.documents}
        anchorPrefix={controller.anchorPrefix}
        routingDecision={controller.routingDecision}
        restsOnRecords={controller.restsOnRecords === true}
        isStreaming={controller.live || controller.cutShort}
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
            {/* No entrance of its own: the thread row owns it, and knows whether
            the answer is arriving or being restored. */}
            {/* `lang` follows the answer (German), not the UI locale. */}
            <article
              className="flex w-full flex-col"
              aria-label={controller.kindLabel}
              aria-busy={controller.live || undefined}
              data-testid={controller.failed ? 'answer-failed' : undefined}
              lang="de"
            >
              {/* A meta reply sits on a quieter surface. */}
              <div
                className={
                  controller.isNote
                    ? 'border-input bg-muted relative overflow-clip rounded-control border'
                    : 'border-input bg-card relative overflow-clip rounded-control border'
                }
              >
                <div
                  ref={controller.frameRef}
                  {...nearestCitationTapFrame}
                  data-answer-body=""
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
                          {unmetCriterion && (
                            <div
                              role="note"
                              className="border-warning bg-warning-subtle text-foreground mb-3 rounded-control border px-3 py-2"
                              data-testid="answer-unmet-criterion"
                            >
                              <MarkdownRenderer content={unmetCriterion} isStreaming={controller.live} remarkPlugins={controller.markerPlugins} />
                            </div>
                          )}
                          <MarkdownRenderer
                            content={body}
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
                  </AnswerOutline>

                  {controller.stoppedMarker}
                  {/* What arrives below the prose: never before it, since an answer
              that opens with three diagrams has pushed itself below the fold. */}
                  {controller.lateBlocks}
                </div>

                {/* Hidden while the answer arrives: hidden content does not shift.
                Its room is kept only below the viewport (`footerReserved`);
                otherwise it opens at the settle. */}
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
                    data-opens-in-view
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
