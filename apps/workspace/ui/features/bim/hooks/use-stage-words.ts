import { useMemo } from 'react'
import { useTranslations } from '@/i18n'
import { bimCopy } from '@/i18n/namespaces/bim'
import { hasNothingToDraw } from '../lib/model-index'
import type { BimModelView } from '../lib/model-link'

export interface StageFacts {
  captureFailed: boolean
  copied: boolean
  copyFailed: boolean
  elementsFailed: boolean
  lookupFailed: boolean
  sourceFailed: boolean
  status: { phase: string; meshCount: number }
  openedAnother: boolean
  openedName: string
  unresolvedHighlights: number
  cappedHighlights: number
  view: Pick<BimModelView, 'model' | 'highlights'>
}

/** What the stage has to warn about, and what it says aloud. */
export function useStageWords({
  captureFailed,
  copied,
  copyFailed,
  elementsFailed,
  lookupFailed,
  sourceFailed,
  status,
  openedAnother,
  openedName,
  unresolvedHighlights,
  cappedHighlights,
  view,
}: StageFacts): { stageWarning: { text: string; retry: boolean } | null; stageAnnouncement: string } {
  const t = useTranslations(bimCopy)
  const stageWarning = useMemo((): { text: string; retry: boolean } | null => {
    if (captureFailed) return { text: t('viewer.capture.failed'), retry: false }
    if (copyFailed) return { text: t('link.failed'), retry: false }
    if (elementsFailed) return { text: t('stage.elementsFailed'), retry: true }
    if (openedAnother) {
      return { text: t('stage.otherModel', { wanted: view.model ?? '', opened: openedName }), retry: false }
    }
    if (unresolvedHighlights > 0) {
      return {
        text: unresolvedHighlights === 1 ? t('card.unresolvedOne') : t('card.unresolved', { count: unresolvedHighlights }),
        retry: false,
      }
    }
    if (cappedHighlights > 0) {
      const groups = view.highlights ?? []
      return {
        text: t('stage.highlightCapped', {
          shown: groups.reduce((sum, group) => sum + group.globalIds.length, 0),
          total: groups.reduce((sum, group) => sum + (group.total ?? group.globalIds.length), 0),
        }),
        retry: false,
      }
    }
    return null
  }, [captureFailed, copyFailed, elementsFailed, openedAnother, unresolvedHighlights, cappedHighlights, view.model, view.highlights, openedName, t])

  const stageAnnouncement = useMemo(() => {
    if (lookupFailed) return t('loadFailed.title')
    if (sourceFailed || status.phase === 'error') return t('viewer.unavailable.title')
    if (copied) return t('link.copied')
    if (status.phase === 'parsing') return t('stage.building')
    if (status.phase === 'downloading') return t('stage.loading')
    if (hasNothingToDraw(status)) return t('viewer.noGeometry.title')
    if (stageWarning) return stageWarning.text
    if (status.phase === 'ready') return t('stage.ready')
    return ''
  }, [lookupFailed, sourceFailed, status, copied, stageWarning, t])

  return { stageWarning, stageAnnouncement }
}
