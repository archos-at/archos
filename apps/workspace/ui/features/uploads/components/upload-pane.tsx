'use client'

import type { JSX } from 'react'
import { useProjectName, useUploadSummary } from '../hooks/use-upload-summary'
import { UploadSummaryBody, UploadSummaryMeta, UploadSummaryMetaSkeleton } from './upload-summary'

/** One upload read where the reader already is, without the dialog around it. */
export function UploadPane({ batchId }: { batchId: string }): JSX.Element {
  const { state, retry } = useUploadSummary(batchId)
  const summary = state.status === 'ready' ? state.summary : null
  const projectName = useProjectName(summary?.scope === 'project' ? summary.projectId : null)
  return (
    <div className="flex flex-col gap-6" data-testid="upload-pane">
      {summary && <UploadSummaryMeta summary={summary} projectName={projectName} />}
      {state.status === 'loading' && <UploadSummaryMetaSkeleton />}
      <UploadSummaryBody state={state} retry={retry} />
    </div>
  )
}
