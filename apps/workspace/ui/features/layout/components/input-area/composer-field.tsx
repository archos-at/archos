import { X } from 'lucide-react'
import { Arrival } from '@/components/motion/height-arrival'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { UploadAnywayButton } from '@/features/documents'
import { Textarea } from '@/components/ui/textarea'
import { cn } from '@/lib/utils'
import { AnimatePresence } from '@/components/motion'
import { HeightArrival } from '@/components/motion/height-arrival'
import { ChatScreeningNotice } from '@/features/chat/components/ChatScreeningNotice'
import { OtherProjectsNotice } from '@/features/chat/components/OtherProjectsNotice'
import { LiveDictationStrip } from '@/features/dictation'
import { InvokedSkillChip } from '@/features/skills/components/InvokedSkillChip'
import { PHONE_QUERY } from '@/hooks/phone-on-its-side'
import { useMediaQuery } from '@/hooks/use-media-query'
import { useEnterSends } from '../../hooks/use-enter-sends'
import type { InputAreaController } from './use-input-area-controller'

export function ComposerField({ controller, resting = false }: { controller: InputAreaController; resting?: boolean }) {
  const enterSends = useEnterSends()
  const phone = useMediaQuery(PHONE_QUERY)
  return (
    <>
      <Textarea
        ref={controller.textareaRef}
        className="max-h-80 min-h-10 resize-none border-0 bg-transparent px-1.5 py-1 text-sm leading-[1.5] shadow-none outline-none! focus-visible:ring-0 pointer-coarse:min-h-11 pointer-coarse:text-base phone:group-data-resting/composer:w-0 phone:group-data-resting/composer:flex-1 phone:group-data-resting/composer:overflow-hidden phone:group-data-resting/composer:py-2.5 phone:group-data-resting/composer:whitespace-nowrap placeholder:truncate"
        value={controller.message}
        onChange={(e) => controller.handleValueChange(e.target.value, e.target.selectionStart)}
        onKeyDown={(e) => {
          if (!controller.dictationShortcut.onKeyDown(e)) controller.handleKeyDown(e)
        }}
        onFocus={controller.noteSendIntent}
        onKeyUp={(e) => {
          controller.dictationShortcut.onKeyUp(e)
          controller.syncMentionQueryFromElement(e.currentTarget)
        }}
        onClick={(e) => controller.syncMentionQueryFromElement(e.currentTarget)}
        onPaste={controller.handlePaste}
        onSelect={controller.rememberDictationCaret}
        onBlur={controller.rememberDictationCaret}
        placeholder={resting && phone ? controller.placeholders.resting : controller.placeholders.open}
        disabled={controller.fieldLocked}
        aria-describedby={controller.typingAhead ? controller.typeAheadHintId : undefined}
        rows={1}
        enterKeyHint={enterSends ? 'send' : 'enter'}
        aria-label={
          controller.isResponseMode
            ? controller.t('inputArea.responseInput')
            : controller.t('inputArea.chatMessageInput')
        }
        role={
          controller.mentionPickerOpen || controller.slash.open || controller.reference.open
            ? 'combobox'
            : undefined
        }
        aria-expanded={
          controller.mentionPickerOpen || controller.slash.open || controller.reference.open
            ? true
            : undefined
        }
        aria-haspopup={
          controller.mentionPickerOpen || controller.slash.open || controller.reference.open
            ? 'listbox'
            : undefined
        }
        aria-autocomplete={
          controller.mentionPickerOpen || controller.slash.open || controller.reference.open
            ? 'list'
            : undefined
        }
        aria-controls={
          controller.reference.open
            ? (controller.reference.aria.listboxId ?? undefined)
            : controller.slash.open
              ? (controller.slash.aria.listboxId ?? undefined)
              : controller.mentionPickerOpen
                ? (controller.mentionAria.listboxId ?? undefined)
                : undefined
        }
        aria-activedescendant={
          controller.reference.open
            ? (controller.reference.aria.activeOptionId ?? undefined)
            : controller.slash.open
              ? (controller.slash.aria.activeOptionId ?? undefined)
              : controller.mentionPickerOpen
                ? (controller.mentionAria.activeOptionId ?? undefined)
                : undefined
        }
      />

      {/* „Sensible Daten" (ADR-0086): what the screen found in the message
                that was not sent, and the only two ways on. Under the textarea, which
                still holds the text as typed. */}
      {/* A chat that drew on another project (ADR-0094): which, and what that
                closes, where the reader is about to share or ask for more. */}
      <Arrival>
        {controller.otherProjects.length > 0 && !controller.screeningHold && (
          <OtherProjectsNotice projects={controller.otherProjects} />
        )}
      </Arrival>

      <Arrival>
        {controller.screeningHold && (
          <ChatScreeningNotice
            findings={controller.screeningHold.masked.findings}
            maskedText={controller.screeningHold.masked.text}
            onSendMasked={controller.sendScreenedMasked}
            onEdit={controller.editScreened}
          />
        )}
      </Arrival>

      {/* The skill this message invokes, if any. Under the textarea and above
                the control row, where the file chips sit: both answer "what is
                attached to what I am about to send?". */}
      <AnimatePresence initial={false}>
        {controller.slash.invokedSkill && (
          <HeightArrival key={`invoked-skill-${controller.slash.invokedSkill.name}`}>
            <InvokedSkillChip
              name={controller.slash.invokedSkill.name}
              description={controller.slash.invokedSkill.description}
              onRemove={controller.cannotContribute ? undefined : controller.slash.clearInvocation}
            />
          </HeightArrival>
        )}
      </AnimatePresence>

      {/* Upload failures: the composer's one alert. */}
      <AnimatePresence initial={false}>
        {controller.uploadError && (
          <HeightArrival key="upload-error">
            <Alert variant="destructive" className="mt-2">
              <AlertDescription className="flex w-full items-start justify-between gap-2">
                <span>
                  {controller.uploadError}
                  <UploadAnywayButton className="flex" />
                </span>
                <button data-attr="chat-clear-error"
                  type="button"
                  onClick={controller.clearError}
                  aria-label={controller.t('dismissError')}
                  className="focus-visible:ring-ring/60 duration-quick inline-flex shrink-0 items-center justify-center rounded-md p-1 opacity-70 transition-opacity ease-out hover:opacity-100 focus-visible:ring-2 pointer-coarse:-m-2.5 pointer-coarse:size-11"
                >
                  <X className="size-4" aria-hidden="true" />
                </button>
              </AlertDescription>
            </Alert>
          </HeightArrival>
        )}
      </AnimatePresence>

      {/* A recording at the width of the card, on a touch screen: the
                level, the time against the limit, and the whole bar as Stop. */}
      <LiveDictationStrip channel={controller.dictationChannel} locale={controller.locale} />

      {/* What capture has to say: one line above the controls, never a
                block that pushes them down. A failed dictation is an alert; the
                reason a microphone cannot be used is a status, said on a press. */}
      <AnimatePresence initial={false}>
        {controller.composerNote && (
          <HeightArrival key="composer-note">
          <p
            role={controller.composerNote.tone === 'error' ? 'alert' : 'status'}
            data-testid="composer-note"
            className={cn(
              'mt-2 flex items-center gap-1 text-xs leading-snug',
              controller.composerNote.tone === 'error'
                ? 'text-destructive'
                : 'text-muted-foreground'
            )}
          >
            <span className="min-w-0 flex-1">{controller.composerNote.text}</span>
            <button data-attr="chat-composer-note"
              type="button"
              onClick={() => controller.setComposerNote(null)}
              aria-label={controller.tCapture('dictation.dismiss')}
              className="text-muted-foreground hover:text-foreground focus-visible:ring-ring/50 inline-flex size-6 shrink-0 items-center justify-center rounded-md focus-visible:ring-2 pointer-coarse:size-11"
            >
              <X className="size-3.5" aria-hidden="true" />
            </button>
          </p>
          </HeightArrival>
        )}
      </AnimatePresence>

      {/* Bottom control row, spaced from the textarea, no rule between:
                the controls pushed right. */}
      {/* On a phone: the hold (when there is one), then ONE row of controls
                that never wraps, so Send cannot be orphaned on a line of its own,
                then the addressee line. From `sm` the two wrappers dissolve
                (`contents`) and the pieces sit in one wrapping row: the
                statements, the buttons pushed right. */}
    </>
  )
}
