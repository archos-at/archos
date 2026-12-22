import type { WorkModeView } from '@/lib/autonomy/wire'

export const reportsInForce = (view: WorkModeView | null | undefined): boolean => view?.mode === 'report' && !view.backToAsking

const WHERE = 'the switch at the message box, or preference-change `act: work-mode`'

/** Which of the two the call itself will do, so that the agent neither asks in words beforehand nor reports too early. */
export function workModeLine(view: WorkModeView): string {
  if (view.mode === 'ask') {
    return `work mode: ask first. Every change waits for the asker's yes on its card (${view.allowed ? WHERE : 'the office has everything asked, only its admin can change that'})`
  }
  if (view.backToAsking) {
    return `work mode: the asker lets safe changes be done at once, but results in this conversation came out otherwise than announced, so every change waits for their yes again until they choose it anew (${WHERE})`
  }
  return (
    `work mode: do it and report (${WHERE}). A call that changes something is carried out at once where it is measured as safe and can be taken back; any other waits for ` +
    "the asker's yes on its card. Make the call and let its answer say which of the two happened: ask nobody in words beforehand, and call nothing done before the answer does"
  )
}
