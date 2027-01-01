import type { JSX } from 'react'

import plan from './floor-plan.generated.json'

/** The ground floor of the website's house, as a plan sheet shows it. */
export function FloorPlan({ className }: { className?: string }): JSX.Element {
  return (
    <svg viewBox={plan.viewBox} aria-hidden="true" focusable="false" fill="none" stroke="currentColor" className={className} data-testid="floor-plan">
      <path d={plan.fine} strokeWidth="0.6" strokeOpacity="0.55" />
      <path d={plan.line} strokeWidth="0.9" />
      <path d={plan.heavy} strokeWidth="2" />
    </svg>
  )
}
