import type { ReactNode } from 'react'
import { act, render, screen } from '@/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { OpenSetupsProvider, useSetupProgressStore, type OpenSetups, type SetupProgress } from './setup-progress'
import { SetupRailEntry, SetupResumeCard } from './setup-entries'

vi.mock('next/navigation', () => ({
  usePathname: () => '/app/projects/p1/chat',
  useSearchParams: () => new URLSearchParams('session=c1'),
}))

const QUESTIONS: SetupProgress = {
  step: 'questions',
  position: 4,
  total: 5,
  openQuestions: 3,
  documents: { read: 23, total: 23 },
  activity: null,
}

const publish = (projectId: string, progress: SetupProgress | null) =>
  useSetupProgressStore.getState().publish(projectId, progress)

beforeEach(() => {
  useSetupProgressStore.setState({ published: {} })
})

const inShell = (openSetups: OpenSetups, children: ReactNode) =>
  render(<OpenSetupsProvider value={openSetups}>{children}</OpenSetupsProvider>)

describe('a setup the shell already knows', () => {
  const both = (
    <>
      <SetupRailEntry projectId="p1" />
      <SetupResumeCard projectId="p1" />
    </>
  )

  it('stands with the first render, before the page has read it, and takes the page’s reading after', () => {
    inShell({ p1: 'questions' }, both)
    expect(screen.getByTestId('setup-rail-entry')).toHaveTextContent('4 of 5')
    expect(screen.getByTestId('setup-resume-card')).toHaveTextContent('Step 4 of 5')

    act(() => publish('p1', QUESTIONS))
    expect(screen.getByTestId('setup-resume-card')).toHaveTextContent('Step 4 of 5 · 3 questions open')
  })

  it('goes when the page reads that the setup is done', () => {
    inShell({ p1: 'profile' }, both)
    act(() => publish('p1', null))
    expect(screen.queryByTestId('setup-rail-entry')).toBeNull()
    expect(screen.queryByTestId('setup-resume-card')).toBeNull()
  })

  it('names no step before the first one was kept, and resumes', () => {
    inShell({ p1: null }, both)
    expect(screen.getByTestId('setup-resume-card')).toHaveTextContent('Setup not finished yet')
    expect(screen.getByRole('link', { name: 'Continue the setup' })).toHaveAttribute(
      'href',
      '/app/projects/p1/chat?session=c1&setup=resume'
    )
  })
})

describe('SetupRailEntry', () => {
  it('shows nothing while the project has no unfinished setup, or another project has one', () => {
    const { unmount } = render(<SetupRailEntry projectId="p1" />)
    expect(screen.queryByTestId('setup-rail-entry')).toBeNull()
    unmount()

    publish('p2', QUESTIONS)
    render(<SetupRailEntry projectId="p1" />)
    expect(screen.queryByTestId('setup-rail-entry')).toBeNull()
  })

  it('says how far the setup is and reopens it on its step, over the page that is open', () => {
    publish('p1', QUESTIONS)
    render(<SetupRailEntry projectId="p1" />)
    const entry = screen.getByTestId('setup-rail-entry')
    expect(entry).toHaveTextContent('Setup')
    expect(entry).toHaveTextContent('4 of 5')
    expect(entry).toHaveAttribute('href', '/app/projects/p1/chat?session=c1&setup=questions')
    expect(entry).toHaveAccessibleName('Continue the setup, step 4 of 5: Questions')
  })
})

describe('what the setup does without the person', () => {
  it.each<[string, Partial<SetupProgress>, string]>([
    ['files on their way', { step: 'reading', activity: 'uploading' }, 'Uploading …'],
    ['a running reading, with the documents it has read', { step: 'reading', activity: 'analyzing', documents: { read: 9, total: 23 } }, 'Analyzing …9 of 23'],
    ['a finished one, with what it left open', { activity: 'ready' }, 'Analysis finished3 open'],
    ['a finished one that left nothing open', { step: 'profile', activity: 'ready', openQuestions: 0 }, 'Analysis finished'],
    ['an interrupted one', { step: 'reading', activity: 'failed' }, 'Analysis interrupted'],
  ])('the sidebar says %s', (_, progress, text) => {
    publish('p1', { ...QUESTIONS, ...progress })
    render(<SetupRailEntry projectId="p1" />)
    const entry = screen.getByTestId('setup-rail-entry')
    expect(entry.textContent).toBe(text)
    expect(entry).toHaveAccessibleName(/^Open the setup: /)
    expect(entry).toHaveAttribute('href', `/app/projects/p1/chat?session=c1&setup=${progress.step ?? 'questions'}`)
  })
})

describe('the setup stands once', () => {
  const HIDDEN_WHERE = /^md:\[body:has\((.+)\)_&\]:hidden$/

  const cardYields = (state: 'expanded' | 'collapsed', rail: ReactNode) => {
    publish('p1', QUESTIONS)
    const { unmount } = render(
      <>
        <div data-slot="sidebar" data-state={state}>{rail}</div>
        <main><SetupResumeCard projectId="p1" /></main>
      </>
    )
    const card = screen.getByTestId('setup-resume-card')
    const yields = [...card.classList].some((name) => {
      const where = HIDDEN_WHERE.exec(name)?.[1]?.replaceAll('_', ' ')
      return where !== undefined && document.querySelector(where) !== null
    })
    unmount()
    return yields
  }

  it('in the open rail alone, and in the card where the rail is closed or says nothing of it', () => {
    expect(cardYields('expanded', <SetupRailEntry projectId="p1" />)).toBe(true)
    expect(cardYields('collapsed', <SetupRailEntry projectId="p1" />)).toBe(false)
    expect(cardYields('expanded', null)).toBe(false)
  })
})

describe('SetupResumeCard', () => {
  it('shows only the setup of the chat’s own project, and none outside a project', () => {
    publish('p2', QUESTIONS)
    const { unmount } = render(<SetupResumeCard projectId="p1" />)
    expect(screen.queryByTestId('setup-resume-card')).toBeNull()
    unmount()

    render(<SetupResumeCard projectId={null} />)
    expect(screen.queryByTestId('setup-resume-card')).toBeNull()
  })

  it('says where the setup paused and what is open, with the way to go on', () => {
    publish('p1', QUESTIONS)
    render(<SetupResumeCard projectId="p1" />)
    const card = screen.getByTestId('setup-resume-card')
    expect(card).toHaveTextContent('Setup: Questions')
    expect(card).toHaveTextContent('3 questions open')
    expect(card).not.toHaveTextContent('documents evaluated')
    expect(screen.getByRole('link', { name: 'Continue' })).toHaveAttribute(
      'href',
      '/app/projects/p1/chat?session=c1&setup=questions'
    )
  })

  it('counts the documents read while some are still unread', () => {
    publish('p1', { ...QUESTIONS, step: 'reading', openQuestions: 0, documents: { read: 9, total: 23 } })
    render(<SetupResumeCard projectId="p1" />)
    expect(screen.getByTestId('setup-resume-card')).toHaveTextContent('9 of 23 documents evaluated for the profile')
  })
})
