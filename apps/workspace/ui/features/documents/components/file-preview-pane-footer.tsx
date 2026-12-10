

import { DocumentActionsMenu } from './document-actions'

import { DiscussDocumentButton } from './discuss-document-button'

import { DocumentReviewMode } from './review/document-review'

import { ReaderActions } from './file-preview-reader'

import type { FilePreviewController } from './use-file-preview-controller'

export function FilePreviewFooter({ controller }: { controller: FilePreviewController }) {
  const { actions, canCollaborate, canManage, closedProjectName, detailsOpen, discussHint, file, handleDeleted, inChat, onRenamed, onReviewOpenChange, onReviewPage, pagePicture, pagesInWell, popoutHref, projectId, reader, readerAnnotate, review, reviewFocus, reviewOpen, reviewTool, scope, setDetailsOpen, sideways, t } = controller
  return (
    <>
        {reader && !sideways && (
          <ReaderActions
            layout="bar"
            detailsLabel={t('preview.peekViews.details')}
            detailsOpen={detailsOpen}
            onDetails={() => setDetailsOpen(true)}
            annotate={readerAnnotate}
            discuss={
              projectId && !inChat ? (
                <DiscussDocumentButton
                  projectId={projectId}
                  documentId={file.id}
                  filename={file.filename}
                  file={file}
                  hint={discussHint}
                  withIcon
                  compact
                  size="default"
                  className="h-11 min-w-0 flex-1 gap-1.5"
                />
              ) : null
            }
            menu={
              <DocumentActionsMenu
                document={file}
                scope={scope}
                actions={['download', 'downloadPdf', 'rename', 'delete']}
                canManage={canManage}
                surface="toolbar"
                side="top"
                onRenamed={onRenamed}
                onDeleted={handleDeleted}
              />
            }
          />
        )}

        {/* No footer page band. It stated the page count a second time, three
            rows below the "Pages" row that already stated it, in a band that cost
            the preview column ~32px of height on every document — the definition
            of a part that could be removed without losing anything. */}

        {pagesInWell && (
          <DocumentReviewMode
            open={reviewOpen}
            onOpenChange={onReviewOpenChange}
            review={review}
            documentName={actions.name}
            picture={pagePicture}
            revisionLabel={
              file.versionCount && file.versionCount > 1
                ? t('review.revision', { number: file.versionCount })
                : null
            }
            canPickAssignee={canCollaborate}
            focusRequest={reviewFocus}
            popoutHref={popoutHref}
            initialTool={reviewTool ?? undefined}
            onPage={onReviewPage}
            projectId={projectId && scope !== 'officeShelf' ? projectId : null}
            protocolFiling={
              projectId && scope !== 'officeShelf' && !closedProjectName ? { projectId, folderId: file.folderId } : null
            }
            planCheck={
              projectId && scope !== 'officeShelf' && !closedProjectName && canCollaborate
                ? {
                    projectId,
                    file: { documentId: file.id, name: actions.name, versionNumber: file.versionCount ?? null },
                  }
                : null
            }
          />
        )}
    </>
  )
}
