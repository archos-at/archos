import { isCoarsePointer } from '@/components/ui/overlay-focus'

/** The stage's own foot, `pb-16`; anything above it is a host's sheet covering the pages. */
const RESTING_FOOT_PX = 64
const TOO_LOW_TO_FIT_PX = 200

export interface StageFrame {
  width: number
  height: number
}

const writing = (): boolean =>
  isCoarsePointer() && document.activeElement instanceof HTMLElement && document.activeElement.matches('textarea, input, [contenteditable="true"]')

/** The room a page is fitted to. Neither a sheet over the stage nor the keyboard while someone writes in it makes it smaller; a new width always does count. */
export function nextStageFrame(before: StageFrame, stage: HTMLElement, content: StageFrame): StageFrame {
  const covered = Math.max(0, (parseFloat(getComputedStyle(stage).paddingBottom) || RESTING_FOOT_PX) - RESTING_FOOT_PX)
  const measured = { width: content.width, height: content.height + covered }
  if (!writing()) return measured
  if (before.width === measured.width) return measured.height < before.height ? before : measured
  return measured.height < TOO_LOW_TO_FIT_PX ? { width: measured.width, height: 0 } : measured
}
