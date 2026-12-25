'use client'

import type { ActionMenuEntry } from '@/components/ui/action-menu'
import { regionAround } from '@/lib/annotations/region'
import { roomAt, roomTitle } from '../../lib/plan-rooms'
import { useCopyLink } from '../review/document-review/copy-link'
import { useItemActions } from '../review/document-review/item-actions'
import type { SheetMenuHost } from '../review/review-page-layer/sheet-menu'
import { toggleDelegation } from '../review/thread-card/delegation'
import { useRoomWords } from './room-card'
import { scaleCheck } from './rooms-scale'
import type { DocumentViewState } from './use-document-view-state'

/** The right-click on the open file's pages: it follows the file view's state, and ends with the file's own actions. */
export function useSheetMenuHost(state: DocumentViewState, file: readonly ActionMenuEntry[]): SheetMenuHost {
  const { calibration, fileView, frame, review, rooms } = state
  const items = useItemActions(review)
  const { copyLink } = useCopyLink({ popoutHref: state.markLinkBase, documentId: review.documentId })
  const words = useRoomWords()
  return {
    items,
    copyLink,
    spotAt: (page, at) => {
      const shown = rooms.pageOf(page)?.rooms ?? []
      const room = roomAt(shown, at)
      return { room: room ? { title: roomTitle(room, shown.indexOf(room), words), keep: null } : null, countAlike: null }
    },
    agent: {
      ask: frame.canAsk && !frame.askRefusal ? (place) => frame.ask(regionAround(place), 'menu') : null,
      delegate: review.agentWakes ? (annotation) => toggleDelegation(review, annotation) : null,
    },
    view: {
      state: fileView.state,
      measures: state.planTools.has('measure'),
      takesRooms: state.takesRooms,
      checkScale: scaleCheck(calibration, state.planTools.has('measure') ? fileView : null),
      stop: () => review.setTool('select'),
      file,
    },
  }
}
