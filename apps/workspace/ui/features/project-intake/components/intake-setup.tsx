'use client'

import type { JSX } from 'react'
import { useMemo } from 'react'
import Link from 'next/link'
import { ClipboardList } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { EmptyState } from '@/components/ui/empty-state'
import { UploadTray } from '@/features/documents/components/upload-tray'
import { uploadPhase } from '@/features/documents/upload-phase'
import { useFilingSuggestions } from '@/features/documents/hooks/use-filing-suggestions'
import { useTranslations } from '@/i18n'
import { projectIntakeCopy } from '@/i18n/namespaces/project-intake'
import type { ProjectIntakeClient } from '@/lib/project-intake/client'
import type { IntakeView } from '@/lib/project-intake/types'
import { useIntake, type UseIntake } from '../hooks/use-intake'
import { useIntakeUpload, type IntakeUploads } from '../hooks/use-intake-upload'
import { IntakeUploadDialogs } from './intake-upload-dialogs'
import { IntakeSetupView } from './intake-setup-view'
import type { SetupStepId } from './steps/types'
import { withArrivedFiles } from '../lib/arrived-files'

export interface IntakeSetupProps {
  projectId: string
  projectName?: string
  collectionName: string
  initial: IntakeView | null
  projectClosed: boolean
  dropKey?: string | null
  client?: ProjectIntakeClient
}

export function IntakeSetup({ initial, ...rest }: IntakeSetupProps): JSX.Element {
  if (initial === null) return <NoIntakeSetup projectId={rest.projectId} />
  return <ConnectedSetup initial={initial} {...rest} />
}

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

function ConnectedSetup({
  projectId,
  projectName,
  collectionName,
  initial,
  projectClosed,
  dropKey = null,
  client,
}: Omit<IntakeSetupProps, 'initial'> & { initial: IntakeView }): JSX.Element {
  const intake = useIntake({ projectId, initial, client })
  const { watch, refresh } = intake
  const uploads = useIntakeUpload({
    projectId,
    collectionName,
    dropKey: projectClosed ? null : dropKey,
    onSettled: () => {
      watch()
      void refresh()
    },
  })
  return (
    <IntakeSetupSession
      intake={intake}
      uploads={uploads}
      projectId={projectId}
      projectName={projectName}
      collectionName={collectionName}
      projectClosed={projectClosed}
    />
  )
}

export interface IntakeSetupSessionProps {
  intake: UseIntake
  uploads: IntakeUploads
  projectId: string
  projectName?: string
  collectionName: string
  projectClosed: boolean
  onStepShown?: (step: SetupStepId) => void
  heldStep?: SetupStepId
  onLeave?: () => void
}

export function IntakeSetupSession({
  intake,
  uploads,
  projectId,
  projectName,
  collectionName,
  projectClosed,
  onStepShown,
  heldStep,
  onLeave,
}: IntakeSetupSessionProps): JSX.Element {
  const { view } = intake
  const { send, shelfUpload, upload } = uploads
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
    >
      {files.length > 0 && (
        <UploadTray
          files={files}
          onRetry={(id) => void upload.retryFile(id)}
          onCancel={upload.cancelFile}
          onCancelAll={upload.cancelUpload}
          onDismiss={upload.dismissFiles}
        />
      )}
      <IntakeUploadDialogs shelfUpload={shelfUpload} />
    </IntakeSetupView>
  )
}
