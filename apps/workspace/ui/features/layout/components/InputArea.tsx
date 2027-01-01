'use client'

import { type FC, memo } from 'react'
import { useChatStarted } from '../hooks/use-chat-started'
import { useComposerRest } from '../hooks/use-composer-rest'
import { useStandsBeforeGlide } from '../hooks/use-stands-before-glide'
import { useHeightGlide } from '@/components/motion/height-glide'
import { useKeyboardUp } from '@/components/shell/use-keyboard-up'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Popover, PopoverAnchor, PopoverContent } from '@/components/ui/popover'

import { FIELD_FOCUS_WITHIN_RING } from '@/components/ui/focus-ring'
import { cn } from '@/lib/utils'
import { THREAD_COLUMN, THREAD_GUTTER } from '@/components/ui/thread-column'
import { FileSourcesTab } from './FileSourcesTab'
import { trackedFileToFileItem } from '@/features/documents/types'
import { FilePreviewDialog } from '@/features/documents/components/file-preview-dialog'
import { MentionPicker } from '@/features/collaboration/components/MentionPicker'
import { SlashCommandPicker } from '@/features/skills/components/SlashCommandPicker'
import { ComposerSearchPicker } from '@/features/search'
import { useInputAreaController } from './input-area/use-input-area-controller'
import { useComposerArriving } from '../hooks/use-composer-arrival'
import type { InputAreaProps } from './input-area/use-input-area-controller'
import { ComposerAboveField, ComposerApproval } from './input-area/composer-above-field'
import { ComposerField } from './input-area/composer-field'
import { ComposerControls } from './input-area/composer-controls'
import { composerHoldsMaterial, composerSaysSomething } from './input-area/composer-contents'

import { useTemporarySwitch } from '@/features/chat/conversation-privacy'

export const InputArea: FC<InputAreaProps> = memo(function InputArea(props) {
  const controller = useInputAreaController(props)
  const chatStarted = useChatStarted()
  const arriving = useComposerArriving(props.isAuthenticated ?? false)
  const temporary = useTemporarySwitch(controller.currentConversationId).pressed
  const keyboardUp = useKeyboardUp()
  const { resting, engage } = useComposerRest(controller.composerRef, {
    message: controller.message,
    holdsMaterial: composerHoldsMaterial(controller),
    saysSomething: composerSaysSomething(controller),
  })
  const glideKey = `${resting} ${controller.coversField}`
  useStandsBeforeGlide(controller.composerRef, glideKey)
  useHeightGlide(controller.composerRef, glideKey)

  return (
    <div
      ref={controller.composerRootRef}
      data-arriving={arriving || undefined}
      data-testid="composer-root"
      className={cn(
        THREAD_COLUMN,
        THREAD_GUTTER,
        'flex flex-col pt-3 pb-[max(0.75rem,var(--shell-inset-bottom,env(safe-area-inset-bottom)))] sm:pt-4 sm:pb-4 short:pt-2 short:pb-[max(0.5rem,var(--shell-inset-bottom,env(safe-area-inset-bottom)))]',
        'data-arriving:**:transition-none'
      )}
    >
      {/* The mention picker is anchored to the composer CARD and opens above it,
          spanning its full width — the Slack/Linear placement. Caret-pixel tracking
          inside a textarea is fragile and buys nothing here. */}
      <Popover
        open={!controller.coversField && (controller.mentionPickerOpen || controller.slash.open || controller.reference.open)}
        onOpenChange={(open) => {
          if (open) return
          controller.setMentionDismissed(true)
          controller.slash.dismiss()
          controller.reference.dismiss()
        }}
      >
        <PopoverAnchor asChild>
          <div
            ref={controller.composerRef}
            data-temporary={temporary || undefined}
            data-resting={resting || undefined}
            onFocus={(event) => {
              if (event.target instanceof HTMLTextAreaElement) engage()
            }}
            className={cn(
              'group/composer @container bg-card/90 supports-[backdrop-filter]:bg-card/85 phone:py-1.5 relative flex flex-col rounded-xl px-3 py-2.5 backdrop-blur-md @min-[40rem]/chat:px-4',
              // Solid on a phone: Safari's blur is not a cover the thread can be trusted under.
              'phone:data-resting:flex-row phone:data-resting:items-end phone:data-resting:py-1',
              'max-md:bg-card max-md:supports-[backdrop-filter]:bg-card max-md:backdrop-blur-none',
              'outline-1 -outline-offset-1 outline-dashed transition-[outline-color,box-shadow] duration-quick ease-out motion-reduce:transition-none',
              temporary ? 'outline-foreground shadow-none' : 'outline-transparent shadow-md',
              FIELD_FOCUS_WITHIN_RING,
              controller.isDisabledByAuth && 'opacity-60'
            )}
          >
            <ComposerApproval controller={controller} />
            <div className={controller.coversField ? 'hidden' : 'contents'} data-testid="composer-writing">
              <ComposerAboveField controller={controller} />
              <ComposerField controller={controller} resting={resting} />
              <ComposerControls controller={controller} />

              {/* One slot: the first applicable hint, announced politely. */}
              <div aria-live="polite">
                {controller.composerHint}
              </div>
            </div>
          </div>
        </PopoverAnchor>

        {/* The panel itself supplies the surface, so the popover contributes
            nothing but placement and width. Focus must NOT move here: the user is
            typing, and the textarea forwards the navigation keys. */}
        <PopoverContent
          anchoredOnPhone
          side="top"
          align="start"
          sideOffset={8}
          className="w-[var(--radix-popover-trigger-width)] border-0 bg-transparent p-0 shadow-none"
          onOpenAutoFocus={(event) => event.preventDefault()}
          onCloseAutoFocus={(event) => event.preventDefault()}
          onFocusOutside={(event) => event.preventDefault()}
          onPointerDown={(event) => event.preventDefault()}
          onMouseDown={(event) => event.preventDefault()}
          onInteractOutside={(event) => {
            const target = event.target as Node | null
            if (target && controller.composerRef.current?.contains(target)) event.preventDefault()
          }}
        >
          {controller.reference.open ? (
            <ComposerSearchPicker
              ref={controller.reference.pickerRef}
              query={controller.reference.query}
              search={controller.reference.search}
              onPick={controller.reference.select}
              onAriaChange={controller.reference.onAriaChange}
            />
          ) : controller.slash.open ? (
            <SlashCommandPicker
              ref={controller.slash.pickerRef}
              instant
              query={controller.slash.query}
              skills={controller.slash.skills}
              loading={controller.slash.loading}
              onSelect={controller.slash.select}
              onAriaChange={controller.slash.onAriaChange}
            />
          ) : (
            <MentionPicker
              ref={controller.mentionPickerRef}
              instant
              query={controller.mentionQuery?.query ?? ''}
              candidates={controller.mentionData?.candidates ?? []}
              canInvite={controller.mentionData?.canInvite ?? false}
              loading={controller.mentionsLoading}
              onSelect={controller.handleMentionSelect}
              onAriaChange={controller.setMentionAria}
            />
          )}
        </PopoverContent>
      </Popover>

      {/* Its row stands on an empty chat too, unseen: mounted with the first
          message, it grew the composer by a line in the frame the chat started. */}
      <p
        className={cn(
          'text-muted-foreground mt-1.5 px-2 text-center text-xs leading-snug',
          'transition-opacity duration-quick ease-out motion-reduce:transition-none',
          !chatStarted && 'opacity-0 max-md:opacity-100',
          keyboardUp && 'phone:hidden',
          chatStarted && 'short:hidden'
        )}
        data-testid="ai-disclosure"
        data-shown={chatStarted || undefined}
      >
        <span className="phone:hidden">{controller.t('inputArea.aiDisclosure')}</span>
        <span className="phone:inline hidden">{controller.t('inputArea.aiDisclosureShort')}</span>
      </p>

      {/* Manage-files dialog — one controlled instance shared by the desktop
          button and the mobile text entry. Mobile: a bottom sheet that slides up
          (85dvh, rounded top, safe-area padding). Desktop (sm+): the standard
          centered dialog. The FileSourcesTab inside is the full browse / upload /
          per-file open+delete surface. */}
      <Dialog open={controller.manageFilesOpen} onOpenChange={controller.setManageFilesOpen}>
        <DialogContent
          className={cn(
            'flex max-w-full flex-col gap-0 rounded-t-2xl rounded-b-none p-0',
            'top-auto bottom-0 left-0 translate-x-0 translate-y-0',
            'h-[85dvh] max-h-[85dvh]',
            'sm:top-[50%] sm:bottom-auto sm:left-[50%] sm:h-auto sm:max-h-[calc(100dvh-2rem)] sm:max-w-lg sm:translate-x-[-50%] sm:translate-y-[-50%] sm:rounded-3xl sm:p-6'
          )}
        >
          <DialogHeader className="border-b px-4 py-3 text-left sm:border-0 sm:p-0">
            <DialogTitle>{controller.t('inputArea.manageFiles')}</DialogTitle>
          </DialogHeader>
          <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-4 pt-2 pb-[max(1rem,env(safe-area-inset-bottom))] sm:px-0 sm:pt-2 sm:pb-0">
            <FileSourcesTab />
          </div>
        </DialogContent>
      </Dialog>

      {/* Read-only preview of an attached file, opened from a successful chip.
          Read-only (canManage=false): the composer is not a management surface —
          that is what the manage-files dialog above is for. */}
      <FilePreviewDialog
        file={controller.previewFile ? trackedFileToFileItem(controller.previewFile) : null}
        canManage={false}
        onClose={() => controller.setPreviewFile(null)}
      />
    </div>
  )
})
