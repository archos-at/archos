import { useEffect, useState, type ReactNode } from 'react'
import { beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'

import { SectionToolRow, SectionToolRowScope } from '@/components/shell/section-tool-row'
import { ProjectSectionFrame } from '@/components/shell/project-section-frame'
import { OfficeLookProvider } from '@/features/design-systems/office-look'
import { RailChatsProvider } from '@/features/layout/components/rail-chats-provider'
import { ProductTour } from '@/features/onboarding/components/product-tour'
import { FeedbackProvider } from '@/features/product-feedback/components'
import { useChatStore } from '@/features/chat/store'
import type { FeedbackThreadsApi } from '@/features/product-feedback/components/feedback-threads'
import { hydrateBeforeThePageArrives } from '@/test-utils/hydrate-before-page'

let pathname = '/app/projects/p1/chat'
vi.mock('next/navigation', () => ({
  usePathname: () => pathname,
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}))
vi.mock('@/adapters/auth', () => ({ useAuth: () => ({ user: { id: 'u1' } }) }))
vi.mock('@/features/collaboration/live-events', () => ({ useLiveEvents: () => ({ connected: true }) }))

const onAPhone = (): void => {
  const matchMedia = window.matchMedia
  window.matchMedia = (query) => ({ matches: true, media: query, addEventListener: () => {}, removeEventListener: () => {} }) as unknown as MediaQueryList
  onTestFinished(() => void (window.matchMedia = matchMedia))
}

/** Renders its chrome again once mounted, as the shell does when it learns where it stands. */
function RendersAgain({ children }: { children: (renders: number) => ReactNode }) {
  const [renders, setRenders] = useState(0)
  useEffect(() => setRenders(1), [])
  return children(renders)
}

beforeEach(() => {
  pathname = '/app/projects/p1/chat'
})

describe('a server page whose code is still on its way stays on screen', () => {
  it('while the rail’s chats load', async () => {
    useChatStore.setState({ currentUserId: 'u1', conversations: [], loadServerConversations: vi.fn(async () => {}) })
    const { pageStayed } = await hydrateBeforeThePageArrives((page) => <RailChatsProvider projectIds={['p1']}>{page}</RailChatsProvider>)
    expect(pageStayed()).toBe(true)
  })

  it('while the office look reads what this browser declined', async () => {
    const { pageStayed } = await hydrateBeforeThePageArrives((page) => (
      <OfficeLookProvider officeName="Studio" rights={{ canManage: true, designsInChat: false, holder: 'u1' }}>
        {page}
      </OfficeLookProvider>
    ))
    expect(pageStayed()).toBe(true)
  })

  it('while the shell around the product tour renders again', async () => {
    const { pageStayed } = await hydrateBeforeThePageArrives((page) => (
      <RendersAgain>
        {(renders) => (
          <ProductTour canAccessOfficeShelf canAccessInbox canManageOrganization={renders > 1}>
            {page}
          </ProductTour>
        )}
      </RendersAgain>
    ))
    expect(pageStayed()).toBe(true)
  })

  it('while the news on the person’s own reports arrives', async () => {
    const list = vi.fn(async () => ({ reports: [], updatedCount: 2, live: true, nextCursor: null, canViewOffice: false }))
    const api: FeedbackThreadsApi = { list, office: vi.fn(), thread: vi.fn(), reply: vi.fn(), submit: vi.fn() }
    const { pageStayed } = await hydrateBeforeThePageArrives((page) => <FeedbackProvider threadsApi={api}>{page}</FeedbackProvider>)
    expect(list).toHaveBeenCalled()
    expect(pageStayed()).toBe(true)
  })

  it('while the tool row measures itself', async () => {
    const { pageStayed } = await hydrateBeforeThePageArrives((page) => (
      <SectionToolRowScope enabled>
        <SectionToolRow>tools</SectionToolRow>
        {page}
      </SectionToolRowScope>
    ))
    expect(pageStayed()).toBe(true)
  })

  it.each(['automation', 'files'])('while the frame of %s settles on a phone', async (section) => {
    pathname = `/app/projects/p1/${section}`
    onAPhone()
    const { pageStayed } = await hydrateBeforeThePageArrives((page) => (
      <ProjectSectionFrame projectId="p1" projectName="Stadthaus Wien">
        {page}
      </ProjectSectionFrame>
    ))
    expect(pageStayed()).toBe(true)
  })
})
