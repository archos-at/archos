'use client'

import { useContext, useMemo, type JSX, type MouseEvent, type ReactNode } from 'react'
import { AppRouterContext } from 'next/dist/shared/lib/app-router-context.shared-runtime'
import { takeCarried } from '@/shared/carried-to-chat'
import { fixtureRuns } from './automation'

const CHAT = '/dev/automation-chat'
const PAGE = '/dev/automation'
const TASK_OF_THE_CHATS = 't-punkte'

function chatViewOf(path: string): string {
  const run = fixtureRuns().find(({ conversationId }) => conversationId && path.includes(conversationId))
  if (run?.status === 'waiting') return 'question'
  if (run && run.approval?.state !== 'open') return 'filed'
  return 'approval'
}

/** Where a link of the product leads inside the previews, or null when it may stay as it is. */
export function previewHref(href: string, message?: string): string | null {
  const url = new URL(href, 'http://preview')
  const [, app, projects, , place] = url.pathname.split('/')
  if (app !== 'app' || projects !== 'projects') return null
  if (place === 'automation') return url.searchParams.has('schedule') ? `${PAGE}?schedule=${TASK_OF_THE_CHATS}` : PAGE
  if (url.searchParams.has('new')) return `${CHAT}?${new URLSearchParams({ view: 'setup', ...(message ? { message } : {}) })}`
  return place === 'chat' ? `${CHAT}?view=${chatViewOf(decodeURIComponent(url.href))}` : null
}

/** Leads every way into the signed-in app to the preview that shows the same place. */
export function AutomationPreviewLinks({ children }: { children: ReactNode }): JSX.Element {
  const router = useContext(AppRouterContext)
  const inPreview = useMemo(
    () =>
      router && {
        ...router,
        push: (...[href, options]: Parameters<typeof router.push>) => {
          const preview = previewHref(href, takeCarried().message)
          if (preview) window.location.assign(preview)
          else router.push(href, options)
        },
      },
    [router],
  )
  const follow = (event: MouseEvent): void => {
    const link = event.target instanceof Element ? event.target.closest('a') : null
    const preview = link && previewHref(link.href)
    if (!preview) return
    event.preventDefault()
    window.location.assign(preview)
  }
  return (
    <AppRouterContext.Provider value={inPreview}>
      <div className="contents" onClickCapture={follow}>
        {children}
      </div>
    </AppRouterContext.Provider>
  )
}
