'use client'

import type { JSX } from 'react'
import { useCallback, useEffect, useMemo, useRef } from 'react'
import Link from 'next/link'
import { ClipboardList } from 'lucide-react'
import { Arrival } from '@/components/motion/height-arrival'
import { Button } from '@/components/ui/button'
import { EmptyState } from '@/components/ui/empty-state'
import { FolderUploadDialog } from '@/features/documents/components/folder-upload-dialog'
import { NameConflictDialog, UploadProblemAlert } from '@/features/documents'
import { UploadTray } from '@/features/documents/components/upload-tray'
import { uploadPhase } from '@/features/documents/upload-phase'
import { useFilingSuggestions } from '@/features/documents/hooks/use-filing-suggestions'
import { useTranslations } from '@/i18n'
import { projectIntakeCopy } from '@/i18n/namespaces/project-intake'
import type { UseIntake } from '../hooks/use-intake'
import { useIntakeUpload } from '../hooks/use-intake-upload'
import { IntakeSetupView } from './intake-setup-view'
import type { SetupStepId } from './steps/types'
import { arrivalOf, withArrivedFiles } from '../lib/arrived-files'

export function NoIntakeSetup({ projectId }: { projectId: string }): JSX.Element {
  const t = useTranslations(projectIntakeCopy)
  return (
    <div className="mx-auto w-full max-w-5xl px-4 py-8 md:px-8" data-testid="intake-none">
      <EmptyState
        icon={ClipboardList}
        title={t('empty.title')}
        description={t('empty.description')}
        action={
          <Button asChild variant="secondary">
            <Link href={`/app/projects/${projectId}/intake`}>{t('empty.action')}</Link>
          </Button>
        }
      />
    </div>
  )
}

export interface IntakeSetupSessionProps {
  intake: UseIntake
  projectId: string
  projectName?: string
  collectionName: string
  projectClosed: boolean
  dropKey?: string | null
  onStepShown?: (step: SetupStepId) => void
  heldStep?: SetupStepId
  onLeave?: () => void
  onAsk?: (question: string) => void
}

export function IntakeSetupSession({
  intake,
  projectId,
  projectName,
  collectionName,
  projectClosed,
  dropKey = null,
  onStepShown,
  heldStep,
  onLeave,
  onAsk,
}: IntakeSetupSessionProps): JSX.Element {
  const { view, watch, refresh } = intake
  const catchUp = useCallback(() => {
    watch()
    void refresh()
  }, [refresh, watch])
  const { send, shelfUpload, upload, droppedFolder } = useIntakeUpload({
    projectId,
    collectionName,
    dropKey: projectClosed ? null : dropKey,
    onSettled: catchUp,
  })
  const wasUploading = useRef(false)
  useEffect(() => {
    const arrived = wasUploading.current && !upload.isUploading
    wasUploading.current = upload.isUploading
    if (arrived) catchUp()
  }, [catchUp, upload.isUploading])
  const filingQuery = useMemo(() => ({ projectId }), [projectId])
  const filing = useFilingSuggestions({
    query: filingQuery,
    refreshKey: view.counts.documentsRead + view.counts.unreadDocuments,
    watching: upload.isUploading || view.status === 'reading',
  })
  const files = useMemo(
    () => upload.trackedFiles.filter((file) => file.collectionName === collectionName),
    [upload.trackedFiles, collectionName]
  )

  return (
    <IntakeSetupView
      view={withArrivedFiles(view, files)}
      projectId={projectId}
      projectName={projectName}
      busy={intake.busy}
      stale={intake.stale}
      canUpload={!projectClosed}
      uploading={upload.isUploading}
      uploadsFailed={files.some((file) => file.status === 'failed')}
      processing={view.counts.documentsRead + view.counts.unreadDocuments === 0 && files.some((file) => uploadPhase(file) === 'processing')}
      onFiles={send}
      droppedFolder={droppedFolder}
      onDecide={intake.decide}
      onChangeBuilding={intake.changeBuilding}
      onReread={() => void intake.reread()}
      onComplete={intake.complete}
      onRetry={() => void intake.refresh()}
      onRefresh={intake.refresh}
      filing={{ entries: filing.byFolder, onSettled: filing.reload }}
      onStepShown={onStepShown}
      heldStep={heldStep}
      onLeave={onLeave}
      onAsk={onAsk}
      tray={
        files.length > 0 && (
          <UploadTray
            files={files}
            onRetry={(id) => void upload.retryFile(id)}
            onCancel={upload.cancelFile}
            onCancelAll={upload.cancelUpload}
            onDismiss={upload.dismissFiles}
            className="border-border rounded-[12px] border"
          />
        )
      }
      arrival={arrivalOf(files)}
    >
      <Arrival>{upload.error && <UploadProblemAlert message={upload.error} onDismiss={upload.clearError} framed />}</Arrival>
      <FolderUploadDialog
        open={shelfUpload.decision.open}
        onOpenChange={shelfUpload.decision.setOpen}
        plan={shelfUpload.decision.plan}
        currentFolderName={null}
        onConfirm={shelfUpload.applyFolderPlan}
        pending={shelfUpload.decision.pending}
        kind={shelfUpload.decision.kind}
        onReleaseChange={shelfUpload.onReleaseChange}
        onRevisionChange={shelfUpload.onRevisionChange}
        onConflictChange={shelfUpload.onConflictChange}
      />
      <NameConflictDialog prompt={shelfUpload.conflictPrompt} />
    </IntakeSetupView>
  )
}
