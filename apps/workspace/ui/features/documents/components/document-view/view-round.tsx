'use client'

import type { ReactNode } from 'react'
import { FileText, UserPlus, Users } from 'lucide-react'
import type { ActionMenuEntry } from '@/components/ui/action-menu'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import { useMeetingInReview, type MeetingInReview } from '../review/document-review/meeting-in-review'
import { useRoundControls } from '../review/document-review/round-controls'
import type { DocumentViewState } from './use-document-view-state'

export type ViewMeeting = Pick<MeetingInReview, 'bar' | 'cardBlock' | 'header'>

export interface ViewRound {
  menuEntries: readonly ActionMenuEntry[] | undefined
  dialog: ReactNode
  meeting: ViewMeeting
  walkKey: (key: string) => boolean
}

export function useViewRound(state: DocumentViewState): ViewRound {
  const t = useTranslations(filesCopy)
  const { review } = state
  const round = useRoundControls({ review, annotations: review.annotations, active: false, subtitle: state.actions.name })
  const meeting = useMeetingInReview(review, {
    projectId: state.projectId ?? null,
    open: (annotation) => state.showMark(annotation.id),
  })
  const onCurrent = state.reviewEnabled && review.revisions.isCurrent
  const running = onCurrent && review.round.open
  const onInvite = onCurrent ? round.onInvite : undefined
  const onMeet = running ? meeting.panel.onStartMeeting : undefined
  const onMinutes = running ? meeting.panel.onCreateMinutes : undefined
  const entries: ActionMenuEntry[] = []
  if (onInvite) {
    entries.push({
      type: 'item',
      id: 'invite',
      label: review.round.open ? t('review.start.invite') : t('review.start.open'),
      icon: UserPlus,
      onSelect: onInvite,
      testId: 'document-view-invite',
      attr: 'document-view-invite',
    })
  }
  if (onMeet) {
    entries.push({
      type: 'item',
      id: 'meeting',
      label: t('review.foot.startMeeting'),
      icon: Users,
      onSelect: onMeet,
      testId: 'document-view-meeting',
      attr: 'document-view-meeting',
    })
  }
  if (onMinutes) {
    entries.push({
      type: 'item',
      id: 'minutes',
      label: t('review.foot.createMinutes'),
      icon: FileText,
      onSelect: onMinutes,
      testId: 'document-view-minutes',
      attr: 'document-view-minutes',
    })
  }
  return {
    menuEntries: entries.length > 0 ? entries : undefined,
    dialog: (
      <>
        {round.dialog}
        {meeting.dialog}
      </>
    ),
    meeting: { bar: meeting.bar, cardBlock: meeting.cardBlock, header: meeting.header },
    walkKey: (key) => {
      if (!meeting.walking || (key !== 'j' && key !== 'k')) return false
      meeting.stepByKey(key)
      return true
    },
  }
}
