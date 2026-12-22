import { fireEvent } from '@testing-library/react'
import { beforeEach, expect, test, vi } from 'vitest'
import { useChatStore } from '@/features/chat/store'
import { render, screen } from '@/test-utils'
import { ModelStarters } from './ModelStarters'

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

test('says what is selected and starts with it', () => {
  render(<ModelStarters model={{ projectName: 'Lindengasse', selection: { count: 4, guids: [], types: { Wall: 4 } } }} />)
  expect(screen.getByTestId('model-starters').textContent).toMatch(/4 walls/i)
  expect(screen.getAllByRole('button')).toHaveLength(3)
})
