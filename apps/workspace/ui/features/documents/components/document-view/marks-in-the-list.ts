import { useEffect, useMemo } from 'react'
import { isLive, type MarkTally } from '@/lib/annotations/types'
import type { DocumentReview } from '../../hooks/use-document-review'
import type { OpenMarksAtApproval } from '../document-review-controls'
import type { FileItem } from '../project-file-workspace'

interface Discussed {
  discussion: DocumentReview
  discussed: boolean
}

const saysTheSame = (shown: MarkTally | null, tally: MarkTally | null): boolean =>
  shown === null || tally === null ? shown === tally : shown.open === tally.open && shown.proposed === tally.proposed && shown.forYou === tally.forYou

export function useMarksTally(
  file: FileItem,
  { discussion, discussed, onMarksChanged }: Discussed & { onMarksChanged?: (documentId: string, tally: MarkTally | null) => void }
): void {
  const shown = file.marks ?? null
  const { load, tallied } = discussion
  useEffect(() => {
    if (!discussed || load !== 'ready' || !onMarksChanged) return
    const { open, proposed, forYou } = tallied
    const tally: MarkTally | null = open + proposed > 0 ? { open, proposed, forYou } : null
    if (!saysTheSame(shown, tally)) onMarksChanged(file.id, tally)
  }, [discussed, load, tallied, shown, onMarksChanged, file.id])
}

export function useOpenMarks({
  discussion,
  discussed,
  showMark,
  openDetails,
}: Discussed & { showMark: (annotationId: string) => void; openDetails: () => void }): OpenMarksAtApproval | null {
  const { load, counts, annotations } = discussion
  const firstLiveMark = annotations.find((annotation) => annotation.onCurrentRevision && isLive(annotation))?.id ?? null
  return useMemo(() => {
    if (!discussed) return null
    const onOpen = () => (firstLiveMark ? showMark(firstLiveMark) : openDetails())
    if (load === 'ready') return { status: 'counted', open: counts.open, proposed: counts.proposed, onOpen }
    return load === 'loading' ? { status: 'loading' } : { status: 'unavailable', onOpen }
  }, [discussed, load, counts.open, counts.proposed, firstLiveMark, showMark, openDetails])
}
