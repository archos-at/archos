'use client'

import type { ReactNode } from 'react'
import { UserPlus } from 'lucide-react'
import type { ActionMenuEntry } from '@/components/ui/action-menu'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import { useRoundControls } from '../review/document-review/round-controls'
import type { DocumentViewState } from './use-document-view-state'

export interface ViewRound {
  menuEntries: readonly ActionMenuEntry[] | undefined
  dialog: ReactNode
}

export function useViewRound(state: DocumentViewState): ViewRound {
  const t = useTranslations(filesCopy)
  const { review } = state
  const round = useRoundControls({ review, annotations: review.annotations, active: false, subtitle: state.actions.name })
  const onCurrent = state.reviewEnabled && review.revisions.isCurrent
  const onInvite = onCurrent ? round.onInvite : undefined
  return {
    menuEntries: onInvite
      ? [
          {
            type: 'item',
            id: 'invite',
            label: review.round.open ? t('review.start.invite') : t('review.start.open'),
            icon: UserPlus,
            onSelect: onInvite,
            testId: 'document-view-invite',
            attr: 'document-view-invite',
          },
        ]
      : undefined,
    dialog: round.dialog,
  }
}
