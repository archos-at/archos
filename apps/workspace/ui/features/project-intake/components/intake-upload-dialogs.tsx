import type { JSX } from 'react'
import { FolderUploadDialog } from '@/features/documents/components/folder-upload-dialog'
import { NameConflictDialog } from '@/features/documents'
import type { IntakeUploads } from '../hooks/use-intake-upload'

export function IntakeUploadDialogs({ shelfUpload }: Pick<IntakeUploads, 'shelfUpload'>): JSX.Element {
  return (
    <>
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
    </>
  )
}
