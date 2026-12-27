'use client'

import type { JSX } from 'react'
import { Suspense, useEffect } from 'react'
import { notFound, useSearchParams } from 'next/navigation'

import { AppSidebar } from '@/components/shell/app-sidebar'
import { useShellOverlays } from '@/components/shell/shell-overlays'
import { FeedbackProvider } from '@/features/product-feedback/components'
import { installConnectionHealthFake } from '../_fixtures/connection-health'
import { feedbackPreviewApi } from '../_fixtures/feedback-threads'
import { installInboxBadgeFake } from '../_fixtures/inbox-badge'
import { DevRailChats } from '../_fixtures/rail-chats'

installInboxBadgeFake(3)
installConnectionHealthFake()

const PATHNAME = '/app/projects/p-1/files'
const PROJECTS = [{ id: 'p-1', name: 'Wohnbau Seestadt Baufeld D12' }]
const OFFICE = 'Musterarchitektur ZT GmbH'
const OFFICES = [
  { id: 'org_1', name: OFFICE, current: true },
  { id: 'org_2', name: 'feld72 Architekten', current: false },
]
const FEEDBACK = feedbackPreviewApi('list')

if (typeof window !== 'undefined' && process.env.NODE_ENV === 'development') {
  try {
    const folded = new URLSearchParams(window.location.search).get('variant') === 'collapsed'
    window.localStorage.setItem('sidebar.collapsed', String(folded))
  } catch {
    // Without storage the rail stands open, which is the default preview anyway.
  }
}

/** The account menu with every row it can have; `?reader=member` shows what most people see, `?variant=collapsed` the folded rail. */
function Preview(): JSX.Element {
  const isMember = useSearchParams()?.get('reader') === 'member'
  const setDrawerOpen = useShellOverlays((state) => state.setMenuOpen)
  useEffect(() => setDrawerOpen(true), [setDrawerOpen])

  return (
    <FeedbackProvider threadsApi={FEEDBACK}>
      <DevRailChats pathname={PATHNAME}>
        <div className="bg-background text-foreground flex h-dvh flex-col overflow-hidden md:flex-row" data-testid="user-menu-preview">
          <AppSidebar
            projectId="p-1"
            projects={PROJECTS}
            pathname={PATHNAME}
            user={{ name: 'Anna Berger', email: 'anna.berger@example.at' }}
            organizationName={OFFICE}
            organizations={isMember ? [] : OFFICES}
            authRequired
            canManagePlatform={!isMember}
            canAccessOfficeShelf
            canAccessInbox
            showAutomation
          />
        </div>
      </DevRailChats>
    </FeedbackProvider>
  )
}

export default function UserMenuDevPage(): JSX.Element {
  if (process.env.NODE_ENV !== 'development') notFound()
  return (
    <Suspense>
      <Preview />
    </Suspense>
  )
}
