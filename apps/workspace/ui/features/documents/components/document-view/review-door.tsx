'use client'

import type { JSX } from 'react'
import { DocumentReviewMode } from '../review/document-review'
import type { DocumentViewState } from './use-document-view-state'

export function ReviewDoor({ state }: { state: DocumentViewState }): JSX.Element | null {
  const { actions, canCollaborate, closedProjectName, file, projectId, scope, t } = state
  if (!state.pagesInWell) return null
  const inProject = projectId && scope !== 'officeShelf' ? projectId : null
  return (
    <DocumentReviewMode
      open={state.reviewOpen}
      onOpenChange={state.onReviewOpenChange}
      review={state.review}
      documentName={actions.name}
      picture={state.pagePicture}
      revisionLabel={file.versionCount && file.versionCount > 1 ? t('review.revision', { number: file.versionCount }) : null}
      canPickAssignee={canCollaborate}
      focusRequest={state.reviewFocus}
      popoutHref={state.popoutHref}
      initialTool={state.reviewTool ?? undefined}
      onPage={state.onReviewPage}
      projectId={inProject}
      protocolFiling={inProject && !closedProjectName ? { projectId: inProject, folderId: file.folderId } : null}
    />
  )
}
