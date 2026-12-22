import type { TrackedFile } from '@/features/documents/types'
import type { IntakeView } from '@/lib/project-intake/types'

/** The view with the files just uploaded, which the intake counts only once their text has been read. */
export function withArrivedFiles(view: IntakeView, files: readonly Pick<TrackedFile, 'status'>[]): IntakeView {
  if (view.status !== 'waiting' || files.some(({ status }) => status === 'uploading')) return view
  const arrived = files.filter(({ status }) => status === 'ingesting' || status === 'success').length
  const known = view.counts.documentsRead + view.counts.unreadDocuments
  if (arrived <= known) return view
  return { ...view, counts: { ...view.counts, unreadDocuments: arrived - view.counts.documentsRead } }
}
