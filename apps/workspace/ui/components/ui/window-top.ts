'use client'

import * as React from 'react'

const MARGIN = '1rem'

/** Where a window that opened in the middle keeps its upper edge, so that a line more in it moves only what is below; it rises once it would leave the screen. */
export function windowTop(height: number, screen: number): { '--window-top': string; '--window-shift': string } {
  const top = `${((Math.max(0, (screen - height) / 2) / screen) * 100).toFixed(3)}dvh`
  return { '--window-top': top, '--window-shift': `min(0px, calc(100dvh - ${MARGIN} - ${top} - 100%))` }
}

export function useWindowTop<Panel extends HTMLElement>(forwarded: React.ForwardedRef<Panel>): React.RefCallback<Panel> {
  return React.useCallback(
    (panel: Panel | null) => {
      if (panel && window.innerHeight > 0 && panel.offsetHeight > 0) {
        for (const [name, value] of Object.entries(windowTop(panel.offsetHeight, window.innerHeight))) panel.style.setProperty(name, value)
      }
      if (typeof forwarded === 'function') return forwarded(panel)
      if (forwarded) forwarded.current = panel
    },
    [forwarded]
  )
}
