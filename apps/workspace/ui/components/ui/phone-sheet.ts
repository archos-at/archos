import type { TouchEvent, TouchEventHandler } from 'react'

import { PHONE_QUERY } from '@/hooks/phone-on-its-side'
import { dragAway } from './drag-away'

export interface PhoneSheetProps {
  'data-phone-sheet': ''
  onTouchStart: TouchEventHandler<HTMLDivElement>
}

function pressEscape(panel: HTMLElement): void {
  panel.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
}

/** A menu, select or popover that a phone opens as a sheet at the bottom edge (`[data-phone-sheet]` in globals.css) and a finger pulls away. */
export function phoneSheet(onTouchStart?: TouchEventHandler<HTMLDivElement>): PhoneSheetProps {
  return {
    'data-phone-sheet': '',
    onTouchStart: (event: TouchEvent<HTMLDivElement>) => {
      onTouchStart?.(event)
      const panel = event.currentTarget
      const innermost = event.target instanceof Element && event.target.closest('[data-phone-sheet]') === panel
      if (innermost && window.matchMedia(PHONE_QUERY).matches) dragAway(event, 'down', () => pressEscape(panel))
    },
  }
}
