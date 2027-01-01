'use client'

import * as React from 'react'
import { Toaster as Sonner, type ToasterProps } from 'sonner'

const TOAST_DURATION_MS = 4000
const TOAST_WIDTH = '25rem'
const CLEAR_OF_THE_EDGES = { top: 'var(--toast-top, 0.5rem)', bottom: 'var(--toast-bottom, 1rem)' }
const UNDER_THE_BAR_OF_A_PHONE_AND_ANY_TITLE_BAR = [
  '[--toast-top:calc(max(0.5rem,env(safe-area-inset-top))+3.5rem)]',
  'md:[--toast-top:max(0.5rem,env(safe-area-inset-top))]',
  '[body:has([data-title-bar])_&]:[--toast-top:calc(max(0.5rem,env(safe-area-inset-top))+3.5rem)]',
].join(' ')
const OVER_A_BAR_AT_THE_FOOT = '[body:has([data-foot-bar])_&]:[--toast-bottom:5.5rem]'
const TWO_ANSWERS_ON_THEIR_OWN_LINE = [
  '[&:has([data-cancel]):has([data-action])]:flex-wrap!',
  '[&:has([data-cancel]):has([data-action])>[data-content]]:basis-[calc(100%-2rem)]!',
  '[&:has([data-action])>[data-cancel]]:ml-auto!',
  '[&:has([data-cancel])>[data-action]]:ml-0!',
].join(' ')

function moveOverList(event: React.FocusEvent, type: 'mousemove' | 'mouseout'): void {
  const list = event.target.closest('[data-sonner-toaster]')
  if (list && !list.contains(event.relatedTarget)) list.dispatchEvent(new MouseEvent(type, { bubbles: true, relatedTarget: document.body }))
}

function Toaster({ ...props }: ToasterProps) {
  const [theme, setTheme] = React.useState<'light' | 'dark'>('light')

  React.useEffect(() => {
    const root = document.documentElement

    const updateTheme = () => {
      setTheme(root.classList.contains('dark') ? 'dark' : 'light')
    }

    updateTheme()

    const observer = new MutationObserver(updateTheme)
    observer.observe(root, { attributes: true, attributeFilter: ['class'] })

    return () => observer.disconnect()
  }, [])

  return (
    <div className="contents" onFocus={(event) => moveOverList(event, 'mousemove')} onBlur={(event) => moveOverList(event, 'mouseout')}>
    <Sonner
      theme={theme}
      position="top-center"
      offset={CLEAR_OF_THE_EDGES}
      mobileOffset={CLEAR_OF_THE_EDGES}
      style={{ '--width': TOAST_WIDTH } as React.CSSProperties}
      richColors={false}
      duration={TOAST_DURATION_MS}
      gap={8}
      className={`toaster group ${UNDER_THE_BAR_OF_A_PHONE_AND_ANY_TITLE_BAR} ${OVER_A_BAR_AT_THE_FOOT}`}
      toastOptions={{
        classNames: {
          toast: `text-popover-foreground rounded-surface shadow-md py-3! ${TWO_ANSWERS_ON_THEIR_OWN_LINE}`,
          default: 'bg-popover',
          loading: 'bg-popover',
          success: 'bg-popover [&_[data-icon]]:text-success',
          error: 'border border-danger bg-danger-subtle [&_[data-icon]]:text-error',
          warning: 'bg-popover [&_[data-icon]]:text-warning',
          info: 'bg-popover [&_[data-icon]]:text-info',
        },
      }}
      {...props}
    />
    </div>
  )
}

function LayerToaster({ id, foot, ...props }: ToasterProps & { id: string; foot: number }) {
  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-0 z-50 h-0 [contain:layout] [&_[data-sonner-toast]]:pointer-events-auto">
      <Toaster id={id} position="bottom-center" offset={{ bottom: foot }} mobileOffset={{ bottom: foot }} {...props} />
    </div>
  )
}

export { LayerToaster, Toaster }
