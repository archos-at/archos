import type { ReactNode } from 'react'
import { act, render, screen } from '@/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { OpenSetupsProvider, useSetupProgressStore, type OpenSetups, type SetupProgress } from './setup-progress'
import { SetupRailEntry, SetupResumeLine } from './setup-entries'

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
      <SetupResumeLine projectId="p1" />
    </>
  )

  it('stands with the first render, before the page has read it, and takes the page’s reading after', () => {
    inShell({ p1: 'questions' }, both)
    expect(screen.getByTestId('setup-rail-entry')).toHaveTextContent('4 of 5')
    expect(screen.getByTestId('setup-resume-line')).toHaveTextContent('Continue the setup')

    act(() => publish('p1', QUESTIONS))
    expect(screen.getByTestId('setup-resume-line')).toHaveTextContent('Continue the setup')
  })

  it('lets the step count stand still when the page reads on', () => {
    inShell({ p1: 'questions' }, <SetupRailEntry projectId="p1" />)
    act(() => publish('p1', { ...QUESTIONS, position: 5 }))
    expect(screen.getByText('5 of 5')).not.toHaveClass('animate-text-lands')
  })

  it('goes when the page reads that the setup is done', () => {
    inShell({ p1: 'profile' }, both)
    act(() => publish('p1', null))
    expect(screen.queryByTestId('setup-rail-entry')).toBeNull()
    expect(screen.queryByTestId('setup-resume-line')).toBeNull()
  })

  it('names no step before the first one was kept, and resumes', () => {
    inShell({ p1: null }, both)
    expect(screen.getByTestId('setup-resume-line')).toHaveAttribute(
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

describe('the setup stands once', () => {
  const HIDDEN_WHERE = /^md:\[body:has\((.+)\)_&\]:hidden$/

  const cardYields = (state: 'expanded' | 'collapsed', rail: ReactNode) => {
    publish('p1', QUESTIONS)
    const { unmount } = render(
      <>
        <div data-slot="sidebar" data-state={state}>{rail}</div>
        <main><SetupResumeLine projectId="p1" /></main>
      </>
    )
    const card = screen.getByTestId('setup-resume-line')
    const yields = [...card.classList].some((name) => {
      const where = HIDDEN_WHERE.exec(name)?.[1]?.replaceAll('_', ' ')
      return where !== undefined && document.querySelector(where) !== null
    })
    unmount()
    return yields
  }

  it('in the open rail alone, and in the line where the rail is closed or says nothing of it', () => {
    expect(cardYields('expanded', <SetupRailEntry projectId="p1" />)).toBe(true)
    expect(cardYields('collapsed', <SetupRailEntry projectId="p1" />)).toBe(false)
    expect(cardYields('expanded', null)).toBe(false)
  })
})

describe('SetupResumeLine', () => {
  it('shows only the setup of the chat’s own project, and none outside a project', () => {
    publish('p2', QUESTIONS)
    const { unmount } = render(<SetupResumeLine projectId="p1" />)
    expect(screen.queryByTestId('setup-resume-line')).toBeNull()
    unmount()

    render(<SetupResumeLine projectId={null} />)
    expect(screen.queryByTestId('setup-resume-line')).toBeNull()
  })

  it('leads on to the step it paused on, and leaves how far that is to the setup', () => {
    publish('p1', QUESTIONS)
    render(<SetupResumeLine projectId="p1" />)
    const line = screen.getByRole('link', { name: 'Continue the setup' })
    expect(line).toHaveAttribute('href', '/app/projects/p1/chat?session=c1&setup=questions')
    expect(line).not.toHaveTextContent(/\d/)
  })

  it('says that the documents are read once work can start', () => {
    publish('p1', { ...QUESTIONS, step: 'reading', openQuestions: 0, start: 'read' })
    render(<SetupResumeLine projectId="p1" />)
    const card = screen.getByTestId('setup-resume-line')
    expect(card).toHaveTextContent('Documents have been read')
    expect(card).not.toHaveTextContent(/of 5|open/)
  })
})
