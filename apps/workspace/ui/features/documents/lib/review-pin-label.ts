import type { useTranslations } from '@/i18n'
import type { AnnotationView } from '@/lib/annotations/types'
import type { RoomPeerState } from '../hooks/use-document-room'
import { markWordKey } from './mark-word'

type Translate = ReturnType<typeof useTranslations>

export function pinLabel(
  t: Translate,
  annotation: Pick<AnnotationView, 'number' | 'kind' | 'status' | 'revisionNumber'> & {
    shape?: AnnotationView['shape']
    finding?: AnnotationView['finding']
    change?: AnnotationView['change']
  },
  agentLine: string | undefined,
  openBy: readonly RoomPeerState[] | undefined,
  { ghost = false, unread = false, forYou = false }: { ghost?: boolean; unread?: boolean; forYou?: boolean } = {}
): string {
  const state =
    annotation.status === 'proposed'
      ? t('review.pinState.proposed')
      : annotation.status === 'resolved'
        ? t('review.pinState.resolved')
        : annotation.status === 'dismissed'
          ? t('review.pinState.dismissed')
          : null
  const earlier = !ghost
    ? null
    : annotation.revisionNumber
      ? t('review.pinState.ghost', { number: annotation.revisionNumber })
      : t('review.pinState.ghostUnnumbered')
  const word = markWordKey(annotation)
  return [
    word === 'annotations.issue'
      ? t('review.pinLabelIssue', { number: annotation.number })
      : word === 'annotations.kinds.change'
        ? [t(word), annotation.change?.area].filter(Boolean).join(' · ')
      : t('review.pinLabel', { number: annotation.number, kind: t(word) }),
    annotation.finding ? t(`review.finding.states.${annotation.finding}`) : null,
    earlier,
    state,
    forYou ? t('review.pinState.forYou') : null,
    unread ? t('review.pinState.unread') : null,
    agentLine,
    openBy && openBy.length > 0
      ? t('review.pinOpenBy', { names: openBy.map((other) => other.peer.name).join(', ') })
      : null,
  ]
    .filter(Boolean)
    .join(' · ')
}
