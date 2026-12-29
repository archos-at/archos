import { beforeEach, describe, expect, test, vi } from 'vitest'
import type { ReactNode } from 'react'
import { render, screen } from '@/test-utils'
import { PHONE_STANDING_ROOM } from '@/features/layout/hooks/use-composer-metrics'
import { AblagePlaceSkeleton, ChatSkeleton, SectionLoading } from './section-loading'

let pathname = ''
let search = ''
let framed = true
vi.mock('next/navigation', () => ({ usePathname: () => pathname, useSearchParams: () => new URLSearchParams(search) }))
vi.mock('@/components/shell/project-section-frame', () => ({
  useSectionBackSlot: () => framed,
  ProjectSectionActions: ({ children }: { children: ReactNode }) => <div data-testid="frame-actions">{children}</div>,
  ProjectSectionTabs: ({ children }: { children: ReactNode }) => <div data-testid="frame-tabs">{children}</div>,
}))

const composerAtRest = () => screen.getByTestId('chat-loading-composer').className.includes('md:top-(--composer-top)')

describe('SectionLoading', () => {
  beforeEach(() => {
    framed = true
    search = ''
    window.localStorage.clear()
    document.cookie = 'chat_resume.p1=; path=/; max-age=0'
  })

  test('the briefing waits in the shape its own page goes on with', () => {
    pathname = '/app/projects/p1/intake'
    render(<SectionLoading />)
    expect(screen.getByTestId('intake-skeleton')).toBeInTheDocument()
    expect(screen.queryByTestId('section-loading')).toBeNull()
  })

  test('any other section waits in the general shape', () => {
    pathname = '/app/projects/p1/members'
    render(<SectionLoading />)
    expect(screen.getByTestId('section-loading')).toBeInTheDocument()
  })

  test('under the frame, whose title already stands, no second head waits', () => {
    pathname = '/app/projects/p1/files'
    render(<SectionLoading />)
    expect(screen.queryByTestId('shelf-head-loading')).toBeNull()
    expect(screen.queryByTestId('section-head-loading')).toBeNull()
  })

  test('before the frame is there, the head is held over the content', () => {
    framed = false
    pathname = '/app/projects/p1/files'
    render(<SectionLoading />)
    expect(screen.getByTestId('shelf-head-loading')).toBeInTheDocument()
  })

  test.each([
    ['files', true],
    ['open-points', false],
  ])('the head held for %s has tabs only where its page has places', (section, tabbed) => {
    framed = false
    pathname = `/app/projects/p1/${section}`
    render(<SectionLoading />)
    expect(screen.queryByTestId('shelf-head-places-loading') !== null).toBe(tabbed)
  })

  test('the chat waits as its composer, not as a page of cards, and fills the room it is given', () => {
    pathname = '/app/projects/p1/chat'
    const { container } = render(<SectionLoading />)
    expect(container.querySelector('[data-slot="chat-loading"]')).toHaveClass('h-full')
    expect(screen.queryByTestId('section-loading')).toBeNull()
  })

  test('a new chat waits as its greeting over a composer at rest', () => {
    pathname = '/app/projects/p1/chat'
    render(<ChatSkeleton />)
    expect(screen.getByTestId('chat-loading-greeting')).toBeInTheDocument()
    expect(composerAtRest()).toBe(true)
  })

  test.each([
    ['a named conversation', 'session=s1', false],
    ['one to take up again', '', true],
  ])('%s waits with the composer at the foot', (_, query, cookie) => {
    pathname = '/app/projects/p1/chat'
    search = query
    if (cookie) document.cookie = 'chat_resume.p1=1; path=/'
    render(<ChatSkeleton />)
    expect(screen.queryByTestId('chat-loading-greeting')).toBeNull()
    expect(composerAtRest()).toBe(false)
  })

  test('on a phone, a new chat’s composer stands open and a thread’s in one row over the notice', () => {
    pathname = '/app/projects/p1/chat'
    const composer = () => screen.getByTestId('chat-loading-composer')
    const fresh = render(<ChatSkeleton />)
    expect(composer().firstElementChild).toHaveClass('phone:h-27')
    expect(screen.getByTestId('chat-loading-standing-room')).toHaveClass(...PHONE_STANDING_ROOM.split(' '))
    fresh.unmount()
    search = 'session=s1'
    render(<ChatSkeleton />)
    expect(composer().firstElementChild).toHaveClass('phone:h-13')
    expect(composer()).toHaveClass('sm:pb-16')
  })

  test('asking for a new chat outweighs one to take up again', () => {
    pathname = '/app/projects/p1/chat'
    search = 'new=1'
    document.cookie = 'chat_resume.p1=1; path=/'
    render(<ChatSkeleton />)
    expect(screen.getByTestId('chat-loading-greeting')).toBeInTheDocument()
  })

  test('the Ablage waits as folders and tiles, with its tool row held', () => {
    pathname = '/app/projects/p1/files'
    render(<SectionLoading />)
    expect(screen.getAllByTestId('folder-card-skeleton').length).toBeGreaterThan(0)
    expect(screen.getAllByTestId('file-card-skeleton').length).toBeGreaterThan(0)
    expect(screen.getByTestId('frame-actions')).toContainElement(screen.getByTestId('shelf-tools-loading'))
  })

  test('the Ablage waits as a list for a reader who keeps a list', () => {
    window.localStorage.setItem('files.view', 'list')
    pathname = '/app/projects/p1/files'
    render(<AblagePlaceSkeleton />)
    const list = screen.getByTestId('file-list-skeleton')
    const head = screen.getByTestId('file-list-skeleton-head')
    for (const folder of screen.getAllByTestId('folder-row-skeleton')) {
      expect(list).toContainElement(folder)
      expect(head.compareDocumentPosition(folder) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    }
    expect(screen.queryByTestId('file-card-skeleton')).toBeNull()
  })

  test('the Ablage’s other places wait as rows', () => {
    pathname = '/app/projects/p1/files/mail'
    render(<AblagePlaceSkeleton />)
    expect(screen.queryByTestId('file-browser-skeleton')).toBeNull()
    expect(screen.queryByTestId('frame-actions')).toBeNull()
  })

  test('automation waits as the board the panel draws while it reads, under its tabs', () => {
    pathname = '/app/projects/p1/automation'
    render(<SectionLoading />)
    expect(screen.getByTestId('task-board-loading')).toBeInTheDocument()
    expect(screen.getByTestId('task-suggestions-loading')).toBeInTheDocument()
    expect(screen.getByTestId('frame-tabs')).toContainElement(screen.getByTestId('automation-places'))
  })

  test('before the frame is there, automation holds its tabs as a placeholder only', () => {
    framed = false
    pathname = '/app/projects/p1/automation'
    render(<SectionLoading />)
    expect(screen.queryByTestId('automation-places')).toBeNull()
    expect(screen.getByTestId('task-board-loading')).toBeInTheDocument()
  })
})
