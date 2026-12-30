import { useState } from 'react'
import { leavePageAt, pageLeftAt } from '../../lib/page-left'

interface ViewPageOptions {
  fileId: string
  isLoading: boolean
  sentTo: number | null
  isLedElsewhere: boolean
}

export interface ViewPage {
  reportedPage: number | null
  reportPage: (page: number) => void
  opensAt: number | null
  viewPage: number
}

/** The page a file opens at and the one on screen: the page it was left at gives way to anything that leads elsewhere. */
export function useViewPage({ fileId, isLoading, sentTo, isLedElsewhere }: ViewPageOptions): ViewPage {
  const [reported, setReported] = useState<{ file: string; page: number } | null>(null)
  if (reported !== null && (reported.file !== fileId || isLoading)) setReported(null)
  const reportPage = (page: number): void => {
    if (reported?.file === fileId && reported.page === page) return
    leavePageAt(fileId, page)
    setReported({ file: fileId, page })
  }
  const [resumed, setResumed] = useState(() => ({ file: fileId, page: pageLeftAt(fileId) }))
  if (resumed.file !== fileId) setResumed({ file: fileId, page: pageLeftAt(fileId) })
  else if (isLedElsewhere && resumed.page !== null) setResumed({ file: fileId, page: null })
  const opensAt = sentTo ?? (resumed.file === fileId && !isLedElsewhere ? resumed.page : null)
  return { reportedPage: reported?.page ?? null, reportPage, opensAt, viewPage: reported?.page ?? opensAt ?? 1 }
}
