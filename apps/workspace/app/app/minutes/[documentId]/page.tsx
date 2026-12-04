import type { JSX } from 'react'
import { notFound } from 'next/navigation'
import { MinutesPage } from '@/features/documents/components/review/meeting/minutes-page'
import { documentFilesHref } from '@/features/documents/lib/document-question'
import { MINUTES_BACK_PARAM, MINUTES_PARAM, MINUTES_VIEW_PARAM } from '@/features/documents/lib/minutes-href'
import { withPageSession } from '@/lib/auth/require-auth'
import { isReviewMeetingsEnabled } from '@/lib/authz/feature-flags'
import { getAccessibleDocument } from '@/lib/documents/access'
import { canWriteDocument } from '@/lib/documents/can-write'
import { getDocumentThumbnail } from '@/lib/documents/document-delivery'
import { readMinutes, readMinutesDraft } from '@/lib/review-meetings/service'
import { appReturnPath } from '@/lib/utils/same-origin-path'

interface MinutesRouteProps {
  params: Promise<{ documentId: string }>
  searchParams: Promise<Record<string, string | string[] | undefined>>
}

const one = (value: string | string[] | undefined): string | null => (typeof value === 'string' ? value : null)

export default async function MinutesRoute({ params, searchParams }: MinutesRouteProps): Promise<JSX.Element> {
  const [{ documentId }, query] = await Promise.all([params, searchParams])
  return withPageSession(async (session) => {
    if (!isReviewMeetingsEnabled(session)) notFound()
    const doc = await getAccessibleDocument(session, documentId, 'read')
    const minutesId = one(query[MINUTES_PARAM])
    const [read, thumbnail, canWrite] = await Promise.all([
      minutesId ? readMinutes(session, doc.id, minutesId, 'office') : readMinutesDraft(session, doc.id, 'office'),
      getDocumentThumbnail(session, doc.id),
      canWriteDocument(session, doc.id),
    ])
    const backHref = appReturnPath(one(query[MINUTES_BACK_PARAM])) ?? (doc.projectId ? documentFilesHref(doc.projectId, doc.id) : null)
    const common = {
      documentId: doc.id,
      sheet: read.content.sheet,
      revisionNumber: read.content.revisionNumber,
      backHref,
      sheetImageUrl: thumbnail.url,
      canWrite,
      print: one(query[MINUTES_VIEW_PARAM]) === 'print',
    }
    return 'minutes' in read ? <MinutesPage {...common} saved={read} /> : <MinutesPage {...common} draft={read} />
  })
}
