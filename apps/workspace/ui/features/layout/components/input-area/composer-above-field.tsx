import { Arrival } from '@/components/motion/height-arrival'
import { Chip } from '@/components/ui/chip'
import { AnimatePresence, motion } from '@/components/motion'
import { HeightArrival } from '@/components/motion/height-arrival'
import { FileChip } from './file-chip'
import { UploadDestinationNote } from '../UploadDestination'
import { ComposerSubjectBar } from '@/features/documents/components/composer-subject-bar'
import { ComposerFrameChip } from '@/features/documents/composer-frame-chip'
import { ConnectorApprovalPanel } from '@/features/chat/open-approval'
import { QuestionPanel } from '@/features/chat/agent-questions'
import { faceFamily, useOfficeLook } from '@/features/design-systems/drawing'
import { ComposerExcerptBar } from '@/features/chat/answer-excerpt'
import { toast } from 'sonner'
import { openSubjectFile } from '@/features/documents/chat-card-parts'
import { dropFileSubject } from '@/features/documents/lib/open-file-peek'
import type { InputAreaController } from './use-input-area-controller'

function showSubjectFile(controller: InputAreaController): void {
  const subject = controller.composerSubject
  if (!subject) return
  void openSubjectFile(subject, controller.projectId).then((opened) => {
    if (!opened) toast.error(controller.t('inputArea.showFileFailed'))
  })
}

export function ComposerApproval({ controller }: { controller: InputAreaController }) {
  if (!controller.approvalPanel) return null
  const { id, ...panel } = controller.approvalPanel
  return <ConnectorApprovalPanel key={id} {...panel} />
}

export function ComposerAboveField({ controller }: { controller: InputAreaController }) {
  const { officeName } = useOfficeLook()
  return (
    <>
      <Arrival>
        {controller.questionPanel && !controller.cannotContribute && (
          <QuestionPanel
            {...controller.questionPanel}
            acceptedFiles={controller.fileUploadConfig.acceptedTypes}
            office={{ name: officeName, familyOf: faceFamily }}
            onFiles={(files) => void controller.handleFilesSelected(files)}
          />
        )}
      </Arrival>
      <ComposerSubjectBar
        subject={controller.composerSubject}
        projectId={controller.projectId}
        onClear={() =>
          dropFileSubject({
            cleared: controller.t('inputArea.subjectCleared'),
            undo: controller.t('inputArea.subjectClearedUndo'),
          })
        }
        onShowFile={
          !controller.fileDockVisible && controller.composerSubject
            ? () => showSubjectFile(controller)
            : undefined
        }
        onResolved={controller.handleSubjectResolved}
      />

      <ComposerFrameChip />

      <ComposerExcerptBar excerpt={controller.composerExcerpt} onClear={controller.clearComposerExcerpt} />

      {/* Inline file chips — one per attached file, above the textarea.
                Live status dot/spinner, retry on failure, ✕ to remove. */}
      {/* The strip and its destination arrive as one block: attaching the
                first file grew the composer by both in a single frame, so the
                textarea the reader was looking at jumped up. `HeightArrival`
                takes the height on the entrance curve while the chips fade in;
                a thread opened with files already attached stands at once. */}
      <AnimatePresence initial={false}>
        {controller.sessionFiles.length > 0 && (
          <HeightArrival key="session-files" testId="composer-session-files">
            <div
              className="relative mb-2 flex [scrollbar-width:none] gap-1.5 overflow-x-auto [mask-image:linear-gradient(to_right,black_calc(100%_-_24px),transparent)] pb-0.5 [-ms-overflow-style:none] [-webkit-mask-image:linear-gradient(to_right,black_calc(100%_-_24px),transparent)] [&::-webkit-scrollbar]:hidden"
              aria-label={controller.t('inputArea.manageFiles')}
            >
              {controller.sessionFiles.map((file) => (
                <FileChip
                  key={file.id}
                  file={file}
                  onOpen={(opened) => {
                    controller.setPreviewFile(opened)
                    const id = opened.serverFileId ?? opened.id
                    controller.boundSessionUploadRef.current = id
                    controller.setComposerSubject({
                      resourceType: 'document',
                      resourceId: id,
                      title: opened.fileName,
                      filename: opened.fileName,
                      shelf: 'session',
                    })
                  }}
                  onRemove={(id) => void controller.deleteFile(id)}
                  onRetry={(id) => void controller.retryFile(id)}
                  readOnly={controller.cannotContribute}
                />
              ))}
            </div>
            <UploadDestinationNote target="session" className="mb-2" />
          </HeightArrival>
        )}
      </AnimatePresence>

      {/* The destination of the chips above — the composer attaches to the
                PRIVATE SESSION and cannot be told otherwise, unlike the sources
                panel, which offers the project corpus as well. Stated in the same
                words the panel uses (shared primitive), so a user who has seen both
                surfaces reads one vocabulary rather than two. */}

      {/* The narrow card's way to the manage-files sheet: below `@sm` the file
                count leaves the action row. Not for a viewer, for whom the count is
                disabled too: what it opens is the write surface. */}
      {controller.attachedFilesCount > 0 && !controller.cannotContribute && (
        <button data-attr="chat-manage-files-open"
          type="button"
          onClick={() => controller.setManageFilesOpen(true)}
          className="text-muted-foreground hover:text-foreground focus-visible:ring-ring/50 touch-target mb-2 self-start rounded-sm text-xs font-medium underline-offset-2 hover:underline focus-visible:ring-2 @sm:hidden"
        >
          {controller.t('inputArea.manageFilesMobile', { count: controller.attachedFilesCount })}
        </button>
      )}

      {/* Text Input */}
      {controller.typingAhead && (
        <span id={controller.typeAheadHintId} className="sr-only">
          {controller.steering
            ? controller.t('inputArea.steerHint')
            : controller.t('inputArea.typeAheadHint')}
        </span>
      )}
      {/* While the reader's own answer runs, Enter steers it: said once,
                small, on the card's top edge, so nobody mistakes the note for a
                question. Out of the flow: every turn starts and ends with it, and
                in the flow it grew the composer by a row and shrank it back. */}
      <AnimatePresence initial={false}>
        {controller.steering && (
          <motion.span
            key="steer-chip"
            className="pointer-events-none absolute top-0 left-3 z-10 -translate-y-1/2 sm:left-4"
            initial={{ opacity: 0, scale: 0.96 }}
            animate={{ opacity: 1, scale: 1, transition: controller.holdEnter }}
            exit={{ opacity: 0, scale: 0.96, transition: controller.holdExit }}
          >
            <Chip
              size="sm"
              variant="outline"
              className="bg-card pointer-events-auto"
              title={controller.t('inputArea.steerHint')}
              data-testid="composer-steer-chip"
            >
              {controller.t('inputArea.steerChip')}
            </Chip>
          </motion.span>
        )}
      </AnimatePresence>
    </>
  )
}
