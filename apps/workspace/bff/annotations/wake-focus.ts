import type { HeadlessUserMessage } from '@/lib/turns/headless-turn'
import { cornersOfBox, spansAnArea } from './measure-shapes'
import { markRegion } from './region'
import type { AnnotationRecord } from './repository'

export type WokenMark = Pick<AnnotationRecord, 'id' | 'page' | 'shape' | 'x' | 'y' | 'w' | 'h' | 'points' | 'anchor' | 'passageExact'>

interface WakeFocus {
  fields: Pick<HeadlessUserMessage, 'focus_region' | 'focus_passage'>
  requires: readonly string[]
}

function outlineOf(mark: WokenMark): [number, number][] {
  if (mark.shape === 'polygon' && mark.points && mark.points.length >= 3 && spansAnArea(mark.points)) return mark.points
  return cornersOfBox(...markRegion(mark))
}

export function wakeFocusOf(mark: WokenMark): WakeFocus {
  if (mark.anchor === 'passage' && mark.passageExact) {
    return {
      fields: { focus_passage: { text: mark.passageExact } },
      requires: ['user_message.focus_passage', 'user_message.reply_in_thread.trigger'],
    }
  }
  return {
    fields: { focus_region: { page: mark.page, points: outlineOf(mark), annotation_id: mark.id } },
    requires: ['user_message.focus_region', 'user_message.focus_region.points'],
  }
}
