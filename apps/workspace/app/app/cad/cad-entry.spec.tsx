import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { I18nProvider } from '@/i18n'
import type { ProgramTask } from '@/lib/cad/program-page'
import { CadEntry } from './cad-entry'

const replace = vi.fn()
vi.mock('next/navigation', () => ({ useRouter: () => ({ replace }) }))
vi.mock('@/features/cad', () => ({
  CadDoorway: ({ onProject }: { onProject: (id: string) => void }) => (
    <button type="button" onClick={() => onProject('p1')}>
      enter
    </button>
  ),
  CadSwitchedOff: () => <p>switched off</p>,
}))
const OFFICE = { name: 'Berger', organizations: [], canCreateProjects: false, managesOffice: false }

const enter = (spoken: 'de' | null, office: typeof OFFICE | null = OFFICE, task: ProgramTask | null = null) =>
  render(
    <I18nProvider initialLocale="en">
      <CadEntry spoken={spoken} office={office} task={task} />
    </I18nProvider>
  )

describe('the entrance from the CAD program', () => {
  beforeEach(() => {
    document.documentElement.lang = 'en'
    vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(Response.json({}))))
  })

  it('speaks the language of the program to a person who has chosen none', async () => {
    enter('de')
    await waitFor(() => expect(document.documentElement.lang).toBe('de'))
  })

  it('arrives at a new chat, so no unfinished answer from last time greets anybody', () => {
    enter(null)
    fireEvent.click(screen.getByRole('button'))
    expect(replace).toHaveBeenCalledWith('/app/projects/p1/chat?new=1')
  })

  it('carries what the menu of the program asked for into that chat', () => {
    enter(null, OFFICE, 'stamps')
    fireEvent.click(screen.getByRole('button'))
    expect(replace).toHaveBeenCalledWith('/app/projects/p1/chat?new=1&task=stamps')
  })

  it('has a page of its own for an office without the program', () => {
    enter(null, null)
    expect(screen.getByText('switched off')).toBeTruthy()
  })
})
