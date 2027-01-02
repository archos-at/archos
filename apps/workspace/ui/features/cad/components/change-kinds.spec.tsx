import { render, screen } from '@testing-library/react'
import { expect, it } from 'vitest'
import { MIXED_ROWS } from '@/app/dev/_fixtures/cad'
import { ChangeKinds } from './change-kinds'
import { WrittenValues } from './written-values'

it('names what an offer deletes and adds, apart from what it changes', () => {
  render(<ChangeKinds rows={MIXED_ROWS} />)
  expect(screen.getByTestId('cad-deletes').textContent?.replaceAll(' ', ' ')).toBe('Will be deleted: Object M-002')
  expect(screen.getByTestId('cad-creates').textContent?.replaceAll(' ', ' ')).toBe('Will be added: 1 column')
  expect(screen.getByTestId('cad-kinds').textContent).not.toContain('bject')
})

it('leaves deleting to the sentence and the button where the offer does nothing else', () => {
  render(<ChangeKinds rows={MIXED_ROWS.filter(({ action }) => action === 'delete')} />)
  expect(screen.queryByTestId('cad-deletes')).toBeNull()
})

it('counts every element under the value it gets, whatever stood there', () => {
  render(<WrittenValues rows={MIXED_ROWS.filter(({ type }) => type === 'Door')} total={96} />)
  const said = screen.getByTestId('cad-written-fields').textContent ?? ''
  expect(said.match(/16/g)).toHaveLength(6)
  expect(said).not.toContain('more')
})
