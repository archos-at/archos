'use client'



import type { JSX, ReactNode } from 'react'
import { toast } from 'sonner'
import { AlertCircle, FolderTree, Info, RotateCcw, ShieldAlert, Sparkles, SquareDashed } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { ClampedText } from '@/components/ui/clamped-text'
import { InspectorGroup, InspectorRow, InspectorSection } from '@/components/ui/inspector-group'
import { Item, ItemActions, ItemContent, ItemDescription, ItemTitle } from '@/components/ui/item'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import { cn } from '@/lib/utils'
import { QuarantineFindings } from '../quarantine-findings'
import { failedWithPreviousVersion, isCitable } from '../document-status'
import { AgentReading } from '../agent-reading'
import { PageReadings } from '../page-readings'
import { IngestFailureNotice } from '../ingest-failure-notice'
import { AssignmentFaces } from '../assignment-faces'
import { AuthorshipLine } from '../authorship-line'
import { DocumentRevisions } from '../document-revisions'
import { DocumentVersionStateBadge } from '../document-version-badge'
import { SitePhotoFindings } from '../site-photo-findings'
import { AssignPopover } from '../assign-popover'
import { AnnotationsSummary } from '../review/annotations-summary'
import { EarlierMarks } from '../review/earlier-marks'
import { exportMenuFor } from '../review/review-export-menu'
import { AskColleagueButton } from '../ask-colleague-button'
import { HeldReview } from '../held-review'
import { ModelDetailsRows } from '@/features/bim/model-view'
import { IfcFileFacts } from './ifc-viewers'
import { MailProvenanceRow, MailThreadTab, ThreadRailViews } from '../mail-thread'
import { RevisionCompareRow } from '../revision-compare-row'
import { isFindable } from '../../lib/in-flight-wording'
import type { DocumentViewState } from './use-document-view-state'
import { ChangesRow } from './change-panel'

export function ViewDetailsContent({ state, detailsLead }: { state: DocumentViewState; detailsLead?: ReactNode }): JSX.Element {
  const { mailFocus, mailThread, railView, setRailView, viewerUserId } = state
  const { isOfficeRendition, previewUrl } = state
  const { actions, assigneeNames, canCollaborate, canManage, details, detailsFailed, detailsLoading, file, fileFacts, handleReingest, hasOwnershipBlock, hasVisualContent, heldVerdict, indexedReady, isFailed, isHeld, isModel, isPhoto, onAssigneesChanged, onLifecycleChanged, onOpenDocument, onReingested, onRevisionChanged, onTagsUpdated, openMarks, pagesInWell, projectId, responsibleNames, retryDetails, review, reviewEnabled, reviewViewer, scope, setShownFinding, setShownPage, showIndexedHeading, showMetadataPanel, showMark, showPage, shownFinding, shownType, t, wellSeen } = state
  return (
    <div data-testid="file-preview-rail" className="flex flex-col">
              <ThreadRailViews
                mail={
                  mailThread && projectId ? (
                    <MailThreadTab
                      key={mailThread.id}
                      projectId={projectId}
                      documentId={file.id}
                      threadId={mailThread.id}
                      folderId={file.folderId}
                      viewerUserId={viewerUserId ?? null}
                      focus={mailFocus}
                    />
                  ) : null
                }
                mailCount={mailThread?.entryCount ?? 0}
                value={railView}
                onValueChange={setRailView}
                detailsLabel={t('preview.peekViews.details')}
              >
              <div className="mb-4 flex min-w-0 flex-wrap items-center gap-1.5">
                {fileFacts && (
                  <span className="text-muted-foreground min-w-0 text-xs tabular-nums" title={file.contentType ?? undefined} data-testid="file-preview-facts">
                    {fileFacts}
                  </span>
                )}
                <DocumentVersionStateBadge
                  versionState={mailThread ? null : file.versionState}
                  versionCount={file.versionCount}
                  lifecycle={file.lifecycle ?? undefined}
                  authoredBy={file.authoredBy}
                  className="shrink-0"
                  testId="file-preview-lifecycle-badge"
                />
                {isOfficeRendition && previewUrl && (
                  <span className="text-muted-foreground text-xs" data-testid="file-preview-rendition-note">
                    {t('preview.renditionNote', { name: file.filename })}
                  </span>
                )}
              </div>
              {projectId && !mailThread && <MailProvenanceRow key={`provenance-${file.id}`} projectId={projectId} documentId={file.id} />}
              {!mailThread && <RevisionCompareRow key={`compare-${file.id}`} file={file} className="mb-4 rounded-control border px-3" />}
              {reviewEnabled && <ChangesRow changes={state.changes} className="mb-4 rounded-control border px-3" />}
              {detailsLead && <div className="mb-5" data-testid="file-preview-details-lead">{detailsLead}</div>}
              {hasOwnershipBlock && (
              <div className="mb-5 flex flex-col gap-3">
                <AuthorshipLine authoredBy={file.authoredBy} />
                {canCollaborate && (
                  <InspectorGroup className="mb-2" data-testid="file-preview-responsible">
                    <Item className="gap-2.5 px-3 py-2 hover:bg-transparent">
                      <AssignmentFaces assignees={file.assignees} faceOnly />
                      <ItemContent>
                        <ItemTitle className="text-name">
                          {responsibleNames || t('assignment.unassigned')}
                        </ItemTitle>
                        <ItemDescription className="text-meta">{t('assignment.responsible')}</ItemDescription>
                      </ItemContent>
                      <ItemActions>
                        <AssignPopover
                          documentId={file.id}
                          assignees={file.assignees ?? []}
                          onChanged={(next) => onAssigneesChanged?.(next)}
                        />
                      </ItemActions>
                    </Item>
                  </InspectorGroup>
                )}
                {projectId && canCollaborate && isCitable(file) && (
                  <AskColleagueButton projectId={projectId} file={file} documentId={file.id} />
                )}
              </div>
              )}
              {isModel && (
                <>
                  <IfcFileFacts documentId={file.id} projectId={projectId} className="mb-3" />
                  <ModelDetailsRows model={state.model} onOpen={state.openModelTool} className="mb-5" />
                </>
              )}
              {showIndexedHeading && (
                <InspectorSection label={t('preview.indexed.title')} icon={Sparkles}>
                  <InspectorGroup>
                    {indexedReady ? (
                      <>
                        {file.summary && <IndexedSummary key={file.id} summary={file.summary} />}
                        <div className={cn('p-3', file.summary && 'pt-1')}>
                          <AgentReading file={file} canManage={canManage} onTagsUpdated={onTagsUpdated} projectId={projectId} />
                        </div>
                      </>
                    ) : (
                      <p className="text-muted-foreground p-3 text-xs leading-relaxed">
                        {isFindable(file.inFlight) ? t('preview.indexed.findable') : t('preview.indexed.pending')}
                      </p>
                    )}
                  </InspectorGroup>
                </InspectorSection>
              )}

              <DocumentRevisions
                key={`revisions-${file.id}`}
                file={file}
                projectId={projectId}
                canManage={canManage}
                viewer={reviewViewer}
                names={assigneeNames}
                onOpenDocument={onOpenDocument}
                onRevisionChanged={onRevisionChanged}
                onLifecycleChanged={(summary) =>
                  onLifecycleChanged?.(file.id, {
                    versionState: summary.state,
                    versionCount: summary.versionCount,
                  })
                }
                openMarks={openMarks}
                askedOnPlan={state.linkQuestion.question !== null}
                className={cn(showIndexedHeading && 'mt-5')}
              />

              {reviewEnabled && (
                <AnnotationsSummary
                  review={review}
                  onShowMark={showMark}
                  earlier={
                    <EarlierMarks
                      review={review}
                      documentName={actions.name}
                      revisionLabel={file.versionCount && file.versionCount > 1 ? t('review.revision', { number: file.versionCount }) : null}
                    />
                  }
                  protocol={exportMenuFor(review.annotations, file.id, state.protocolFiling)}
                  className="mt-5"
                />
              )}

              {state.takesRooms && (
                <InspectorSection label={t('preview.drawingTools.room')} icon={SquareDashed} className="mt-5" data-testid="document-details-rooms">
                  <InspectorGroup>
                    <Item className="gap-2.5 px-3 py-2 hover:bg-transparent">
                      <ItemContent>
                        <ItemDescription className="text-meta">{t('preview.drawingTools.hint.room')}</ItemDescription>
                      </ItemContent>
                      <ItemActions>
                        <Button type="button" variant="secondary" size="sm" data-testid="document-details-take-room" data-attr="drawing-room-open" onClick={state.takeRoom}>
                          {t('preview.drawingTools.takeRoom')}
                        </Button>
                      </ItemActions>
                    </Item>
                  </InspectorGroup>
                </InspectorSection>
              )}

              {isPhoto && projectId && !isHeld && (
                <SitePhotoFindings
                  key={`site-photo-${file.id}`}
                  photoId={file.id}
                  projectId={projectId}
                  className="mt-5"
                />
              )}

              {showMetadataPanel && hasVisualContent && (
                <PageReadings
                  details={details}
                  loading={detailsLoading}
                  failed={detailsFailed}
                  onRetry={retryDetails}
                  onShowPage={pagesInWell && wellSeen ? showPage : undefined}
                  className="mt-5"
                />
              )}

              {file.originPath && (
                <InspectorSection
                  label={t('preview.properties')}
                  icon={Info}
                  className="mt-5"
                >
                  <InspectorGroup>
                    <InspectorRow label={t('preview.originPath')} icon={FolderTree}>
                      <button data-attr="file-origin-path"
                        type="button"
                        onClick={() => {
                          void navigator.clipboard
                            ?.writeText(file.originPath!)
                            .then(() => toast.success(t('preview.originPathCopied')))
                            .catch(() => toast.error(t('preview.originPathCopyFailed')))
                        }}
                        title={file.originPath}
                        className="hover:text-foreground/80 block max-w-full truncate text-left font-mono font-normal underline-offset-2 hover:underline"
                        data-testid="file-origin-path"
                      >
                        {file.originPath}
                      </button>
                    </InspectorRow>
                  </InspectorGroup>
                </InspectorSection>
              )}

              {isFailed && (
                <div className="mt-6 space-y-2.5">
                  <div className="flex items-start gap-2">
                    <AlertCircle className="text-destructive mt-0.5 size-4 shrink-0" aria-hidden />
                    <div className="min-w-0 space-y-1">
                      <p className="text-destructive text-sm font-medium">
                        {t('preview.ingestionFailed')}
                      </p>
                      <IngestFailureNotice
                        errorMessage={file.errorMessage}
                        sentenceClassName="text-muted-foreground"
                        testId="preview-ingest-failure"
                      />
                      {failedWithPreviousVersion(file) && (
                        <p className="text-muted-foreground break-words text-xs">
                          {t('preview.ingestionFailedPreviousVersionKept')}
                        </p>
                      )}
                    </div>
                  </div>
                  {file.retryable === false ? (
                    <p className="text-muted-foreground break-words text-xs" data-testid="preview-retry-would-fail-again">
                      {t('preview.retryWouldFailAgain')}
                    </p>
                  ) : (
                    canManage && (
                      <Button
                        type="button"
                        variant="secondary"
                        className="w-full gap-2"
                        data-attr="document-read-again"
                        onClick={handleReingest}
                        disabled={actions.isReingesting}
                      >
                        <RotateCcw className="size-4" aria-hidden />
                        {actions.isReingesting
                          ? t('preview.retryingIngestion')
                          : t('preview.retryIngestion')}
                      </Button>
                    )
                  )}
                </div>
              )}

              {isHeld && (
                <div className="mt-6 space-y-2.5" data-testid="preview-held">
                  <div className="flex items-start gap-2">
                    <ShieldAlert className="text-warning mt-0.5 size-4 shrink-0" aria-hidden />
                    <div className="min-w-0 space-y-2">
                      <p className="text-warning text-sm font-medium">{t('preview.heldTitle')}</p>
                      <QuarantineFindings
                        verdict={heldVerdict}
                        onShowFinding={
                          shownType === 'application/pdf'
                            ? (finding) => {
                                setShownPage(null)
                                setShownFinding(finding)
                              }
                            : undefined
                        }
                        shownFinding={shownFinding}
                        testId="preview-held-findings"
                      />
                      <HeldReview
                        key={file.id}
                        documentId={file.id}
                        scope={scope}
                        actions={actions}
                        onReleased={(status) => onReingested?.(file.id, status)}
                      />
                    </div>
                  </div>
                </div>
              )}


              </ThreadRailViews>
    </div>
  )
}

const SUMMARY_CLAMP_LINES = 5

function IndexedSummary({ summary }: { summary: string }) {
  const t = useTranslations(filesCopy)
  return (
    <div className="p-3">
      <ClampedText
        lines={SUMMARY_CLAMP_LINES}
        moreLabel={t('preview.summaryMore')}
        lessLabel={t('preview.summaryLess')}
        className="text-foreground text-sm leading-5"
      >
        {summary}
      </ClampedText>
    </div>
  )
}
