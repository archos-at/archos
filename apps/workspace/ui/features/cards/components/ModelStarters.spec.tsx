import { act, fireEvent } from '@testing-library/react'
import { beforeEach, expect, test, vi } from 'vitest'
import { readWorkMode } from '@/adapters/api/work-mode-client'
import { useChatStore } from '@/features/chat/store'
import { lookAgain } from '@/features/work-mode/hooks/use-work-mode'
import { render, screen } from '@/test-utils'
import { ModelStarters } from './ModelStarters'

vi.mock('@/adapters/api/work-mode-client', () => ({ readWorkMode: vi.fn(), saveWorkMode: vi.fn() }))

const send = vi.fn()
beforeEach(() => {
  send.mockClear()
  useChatStore.setState({ chatSendFn: send })
})

test('one press asks about the open model, by its name', () => {
  render(<ModelStarters model={{ projectName: 'Lindengasse', selection: null }} />)
  expect(screen.getAllByRole('button')).toHaveLength(3)
  fireEvent.click(screen.getAllByRole('button')[0])
  expect(send).toHaveBeenCalledTimes(1)
  expect(send.mock.calls[0][0]).toContain('Lindengasse')
})

test('starts with one thing to see, one to check and one to change, and says who decides', () => {
  render(<ModelStarters model={{ projectName: 'Lindengasse', selection: null }} />)
  expect(screen.getAllByRole('button').map(({ textContent }) => textContent)).toEqual(['Colour walls', 'Check model', 'Number doors'])
  expect(screen.getByText('Only what you confirm is changed.')).toBeTruthy()
})

test('says what happens right away to a person who has safe work done without asking', async () => {
  vi.mocked(readWorkMode).mockResolvedValue({ mode: 'report', allowed: true })
  act(lookAgain)
  render(<ModelStarters model={{ projectName: 'Lindengasse', selection: null }} />)
  expect(await screen.findByText(/Safe work is done right away/)).toBeTruthy()
  expect(screen.queryByText('Only what you confirm is changed.')).toBeNull()
})

test('says what is selected and starts with it', () => {
  render(<ModelStarters model={{ projectName: 'Lindengasse', selection: { count: 4, guids: [], types: { Wall: 4 } } }} />)
  expect(screen.getByTestId('model-starters').textContent).toMatch(/4 walls/i)
  expect(screen.getAllByRole('button')).toHaveLength(3)
})
