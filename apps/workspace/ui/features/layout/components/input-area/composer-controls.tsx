import { useRef, useState } from 'react'
import { ArrowUp, FileText, Loader2, Square } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Spinner } from '@/components/ui/spinner'
import { cn } from '@/lib/utils'
import { AnimatePresence, motion } from '@/components/motion'
import { EffortDial, type EffortDialHandle } from '@/features/chat/components/effort-dial'
import { TemporaryChatToggle } from '@/features/chat/conversation-privacy'
import { ConnectorSwitches } from '@/features/chat/connector-switches'
import { useAppConfig } from '@/shared/context'

import { DictationButton } from '@/features/dictation'
import { ComposerAttach } from '../ComposerAttach'
import { AddresseeIndicator } from '@/features/collaboration/components/AddresseeIndicator'
import type { InputAreaController } from './use-input-area-controller'
import { COMPOSER_ACTIONS, COMPOSER_ROW, EFFORT_IN_ROW } from './composer-helpers'

const LEAVES_AT_REST = 'phone:group-data-resting/composer:hidden'

export function ComposerControls({ controller }: { controller: InputAreaController }) {
  const { connectorsEnabled } = useAppConfig()
  const effortDial = useRef<EffortDialHandle>(null)
  const [effortInMenu, setEffortInMenu] = useState<string | null>(null)
  return (
    <>
      <div className={COMPOSER_ROW}>
        {/* The hold, said out loud. Without it the message simply
                      vanishes from the composer and nothing arrives — which reads
                      as a dropped send, the one impression a held message must not
                      give. The way out is offered beside it: a reader who does not
                      want to wait for the file can ask now and get the answer they
                      would have got before this existed. */}
        <AnimatePresence initial={false}>
          {controller.heldForUpload.held !== null && (
            <motion.span
              key="held-for-upload"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1, transition: controller.holdEnter }}
              exit={{ opacity: 0, transition: controller.holdExit }}
              className="text-muted-foreground flex basis-full items-center gap-1.5 text-xs @lg:order-2 @lg:basis-auto"
              data-testid="composer-held-for-upload"
              role="status"
            >
              <Loader2 className="size-3.5 animate-spin motion-reduce:animate-none" aria-hidden />
              {controller.t('inputArea.heldForUpload')}
              <button data-attr="chat-send-held-now"
                type="button"
                onClick={controller.sendHeldNow}
                className="text-foreground touch-target font-medium underline-offset-2 hover:underline"
              >
                {controller.t('inputArea.heldForUploadSendNow')}
              </button>
            </motion.span>
          )}
        </AnimatePresence>

        <div className="contents">
          {/* Datenbasis — the one control for WHERE the agent may look.
                  WITHHELD for now (product decision, 2026-08): the picker is
                  commented out rather than deleted so it can return. While it is
                  hidden, every turn goes out with the fetch default — every
                  available source enabled (`fetchDataSources`) — so nothing
                  narrows silently; only a conversation that saved a narrower
                  selection while the control existed still restores it.
                  To restore: uncomment this block and import `SourceBasisPicker`,
                  `SourceBasisTrigger` and `Popover`, `PopoverTrigger`,
                  `PopoverContent`.

                  The trigger names the mix (a preset, a set of strata, "Alle
                  Quellen"); it never renders a bare count, because the count it
                  used to render was wrong in both directions — see
                  components/source-basis. Open state is lifted so the trigger can
                  tell "the reader is watching the picker" from "a preset click
                  landed off-screen".

                  <Popover open={sourcesOpen} onOpenChange={setSourcesOpen}>
                    <PopoverTrigger asChild>
                      <SourceBasisTrigger disabled={cannotContribute} pickerOpen={sourcesOpen} />
                    </PopoverTrigger>
                    <PopoverContent
                      side="top"
                      align="start"
                      className="w-88 max-w-[calc(100vw-2rem)] p-3"
                    >
                      <SourceBasisPicker />
                    </PopoverContent>
                  </Popover> */}

          {/* Right Actions: manage-files, effort, attach, dictation, send —
                  pushed right. Dictation sits beside Send, where the thumb ends up. */}
          <div data-testid="composer-actions" className={COMPOSER_ACTIONS}>
            {/* Manage files — opens a Dialog hosting the full FileSourcesTab
                    (browse, upload zone, per-file delete). Replaces the old
                    right-panel toggle. Shown only when files exist. */}
            {controller.attachedFilesCount > 0 && (
              <Button
                variant="ghost"
                size="sm"
                className="text-muted-foreground hidden h-8 rounded-lg px-2.5 @sm:inline-flex pointer-coarse:h-11"
                disabled={controller.cannotContribute || !controller.knowledgeLayerAvailable}
                onClick={() => controller.setManageFilesOpen(true)}
                aria-label={controller.t('inputArea.manageFilesCount', {
                  count: controller.attachedFilesCount,
                })}
                title={
                  controller.knowledgeLayerAvailable
                    ? controller.t('inputArea.manageFiles')
                    : controller.t('inputArea.uploadNotAvailable')
                }
              >
                <FileText className="size-3" aria-hidden="true" />
                <span className="text-xs font-medium">{controller.attachedFilesCount}</span>
              </Button>
            )}

            {/* Whether anything from this chat is kept (ADR-0180), beside the
                        other per-chat setting. Also while the agent waits for an
                        answer to its own question: the chat is the same, and a
                        person who decides then that nothing should be kept must
                        find the switch where it always is. */}
            <TemporaryChatToggle
              className={LEAVES_AT_REST}
              conversationId={controller.currentConversationId}
              disabled={controller.cannotContribute}
              glyphWhenNarrow={controller.questionPanel !== null}
            />

            {/* How hard the agent thinks, for this chat. A HITL response is
                        not a question, so the dial has nothing to say there. It is
                        hidden rather than unmounted, to hand its focus to the
                        field, and gives its room to Skip.
                        In a narrow card on a touch screen it leaves the row for
                        the paperclip's menu, which opens it from there. */}
            <EffortDial
              ref={effortDial}
              onMenuEntry={setEffortInMenu}
              className={cn(EFFORT_IN_ROW, LEAVES_AT_REST)}
              conversationId={controller.currentConversationId}
              disabled={controller.cannotContribute}
              hidden={controller.isResponseMode}
              focusOnHide={controller.textareaRef}
            />

            {/* Attach: the file picker with a mouse; on a touch screen a menu
                        that opens the camera, the photo library or the documents. */}
            <ComposerAttach
              acceptedTypes={controller.fileUploadConfig.acceptedTypes}
              photos={controller.photos}
              personal={!controller.chatHasProject}
              disabled={controller.cannotContribute}
              refusal={controller.attachRefusal}
              onFiles={(files, source) => void controller.handleFilesSelected(files, source)}
              effort={
                effortInMenu
                  ? { label: effortInMenu, open: (anchor) => effortDial.current?.openFrom(anchor) }
                  : null
              }
              connectors={
                connectorsEnabled ? <ConnectorSwitches conversationId={controller.currentConversationId} /> : null
              }
            />

            {/* Voice dictation, beside Send: the most used one-handed action
                        after sending, where the thumb already is. */}
            <DictationButton
              locale={controller.locale}
              disabled={controller.cannotContribute || controller.draftLocked}
              onTranscript={controller.handleTranscript}
              readContext={controller.readDictationContext}
              onError={controller.reportDictationError}
              onExplain={controller.explainDictation}
              channel={controller.dictationChannel}
            />

            {/* Where the row has to break, Skip stays beside Send. */}
            <span
              className={cn(
                'flex shrink-0 items-center gap-1',
                controller.sendGlyph === 'send' && LEAVES_AT_REST
              )}
            >
              {controller.questionPanel && (
                <Button
                  variant="ghost"
                  size="sm"
                  data-attr="chat-question-skip"
                  disabled={controller.disabled}
                  onClick={controller.questionPanel.onSkip}
                >
                  {controller.tChat('agentPrompt.questions.skip')}
                </Button>
              )}

              {/* Send and Stop are ONE control whose glyph morphs. They used to be
                      two buttons swapped by a ternary, so the press target vanished
                      under the pointer the moment a turn started, keyboard focus was
                      dropped with it, and the loading state between them was the
                      literal text "...". Now the button stays put (Fitts: the
                      target the reader just hit is still there, and still focused),
                      only its job changes, and the glyph says which job: arrow to
                      send, square to stop. The square appears as soon as the turn
                      exists in the store, which is when the send is accepted, and the
                      arrow comes back the moment Stop is pressed, because
                      `stopStreaming` settles the turn locally rather than waiting for
                      the server's cancel. The spinner is only the residual case of a
                      turn loading with no stop to offer (a HITL answer in flight).
                      isResponseMode always shows send, so a HITL answer can be
                      submitted mid-turn. */}
              <Button
                size="icon"
                className="relative size-9 shrink-0 rounded-lg shadow-md active:scale-[0.96]"
                disabled={
                  controller.showStop
                    ? controller.cannotContribute
                    : !controller.canSend || controller.disabled
                }
                onClick={controller.handleSendControlClick}
                onKeyDown={controller.handleSendControlKeyDown}
                aria-busy={!controller.showStop && controller.isLoading ? true : undefined}
                aria-label={
                  controller.showStop
                    ? controller.t('inputArea.stopStreaming')
                    : controller.isResponseMode
                      ? controller.t('inputArea.sendResponse')
                      : controller.t('inputArea.sendMessage')
                }
                aria-keyshortcuts={controller.showStop ? 'Escape' : undefined}
                title={
                  controller.showStop
                    ? controller.t('inputArea.stopStreamingTitle')
                    : controller.pendingCount > 0
                      ? controller.t('inputArea.sendWhilePending')
                      : controller.t('inputArea.sendQuery')
                }
              >
                <AnimatePresence mode="popLayout" initial={false}>
                  <motion.span
                    key={controller.sendGlyph}
                    data-glyph={controller.sendGlyph}
                    className="inline-flex"
                    initial={{ opacity: 0, scale: 0.6 }}
                    animate={{ opacity: 1, scale: 1, transition: controller.glyphEnter }}
                    exit={{ opacity: 0, scale: 0.6, transition: controller.glyphExit }}
                  >
                    {controller.sendGlyph === 'stop' ? (
                      <Square className="size-3.5 fill-current" aria-hidden="true" />
                    ) : controller.sendGlyph === 'sending' ? (
                      <Spinner size="xs" aria-hidden="true" />
                    ) : (
                      <ArrowUp className="size-4" aria-hidden="true" />
                    )}
                  </motion.span>
                </AnimatePresence>
              </Button>
            </span>
          </div>
        </div>

        {/* Who this message goes to — ALWAYS, whenever collaboration exists at
                  all. The point of it being unconditional: if it only appeared in the
                  unusual case, "the agent is next" would remain something the user has to
                  infer from an absence. Borderless on purpose — it is a statement
                  standing among buttons, and must not read as one. */}
        {controller.canMention && (
          <AddresseeIndicator
            className={LEAVES_AT_REST}
            mentions={controller.activeMentions}
            awaitingHuman={controller.threadAwaitsHuman}
            onMentionSomeone={
              controller.cannotContribute ? undefined : controller.handleMentionSomeone
            }
          />
        )}
      </div>
    </>
  )
}
