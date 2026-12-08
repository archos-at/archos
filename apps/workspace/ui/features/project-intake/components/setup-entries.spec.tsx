import { render, screen } from '@/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { INTAKE_READING, INTAKE_READY } from '@/app/dev/_fixtures/project-intake'
import { setupProgressOf, useSetupSheet } from '../lib/setup-sheet'
import { SetupRailEntry, SetupResumeCard } from './setup-entries'

const current = vi.hoisted(() => ({ project: null as { id: string } | null }))

vi.mock('next/navigation', () => ({
  usePathname: () => '/app/projects/p1/chat',
  useSearchParams: () => new URLSearchParams('session=c1'),
}))
vi.mock('@/features/projects/lib/current-project', () => ({ useCurrentProject: () => current.project }))

beforeEach(() => {
  useSetupSheet.setState({ progress: {} })
  current.project = { id: 'p1' }
})

describe('SetupRailEntry', () => {
  it('shows nothing while the project has no unfinished setup', () => {
    render(<SetupRailEntry projectId="p1" />)
    expect(screen.queryByTestId('setup-rail-entry')).toBeNull()
  })

  it('says how far the setup is and reopens it on its step, over the page that is open', () => {
    useSetupSheet.getState().publish('p1', setupProgressOf(INTAKE_READY, 'questions'))
    render(<SetupRailEntry projectId="p1" />)
    const entry = screen.getByTestId('setup-rail-entry')
    expect(entry).toHaveTextContent('Setup')
    expect(entry).toHaveTextContent('4 of 5')
    expect(entry).toHaveAttribute('href', '/app/projects/p1/chat?session=c1&setup=questions')
    expect(entry).toHaveAccessibleName('Continue the setup, step 4 of 5: Questions')
  })
})

describe('SetupResumeCard', () => {
  it('shows nothing outside a project, or once the setup is finished', () => {
    current.project = null
    useSetupSheet.getState().publish('p1', setupProgressOf(INTAKE_READY, 'questions'))
    const { unmount } = render(<SetupResumeCard />)
    expect(screen.queryByTestId('setup-resume-card')).toBeNull()
    unmount()

    current.project = { id: 'p1' }
    useSetupSheet.getState().publish('p1', null)
    render(<SetupResumeCard />)
    expect(screen.queryByTestId('setup-resume-card')).toBeNull()
  })

  it('says where the setup paused and what is open, with the way to go on', () => {
    useSetupSheet.getState().publish('p1', setupProgressOf(INTAKE_READY, 'questions'))
    render(<SetupResumeCard />)
    const card = screen.getByTestId('setup-resume-card')
    expect(card).toHaveTextContent('Setup paused at Questions')
    expect(card).toHaveTextContent('4 questions open')
    expect(card).not.toHaveTextContent('documents read')
    expect(screen.getByRole('link', { name: 'Continue' })).toHaveAttribute(
      'href',
      '/app/projects/p1/chat?session=c1&setup=questions'
    )
  })

  it('counts the documents read while some are still unread', () => {
    useSetupSheet.getState().publish('p1', setupProgressOf(INTAKE_READING, 'reading'))
    render(<SetupResumeCard />)
    expect(screen.getByTestId('setup-resume-card')).toHaveTextContent('9 of 23 documents read')
  })
})
