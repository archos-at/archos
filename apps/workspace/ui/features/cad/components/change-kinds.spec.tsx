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

const ROW = { guid: null, elementId: null, story: null, field: null, before: null, after: null }

it('says how many elements go with a story, also where a picture shows another deletion', () => {
  const story = { ...ROW, type: 'Story', elementId: '2. OG', action: 'delete' as const, before: { elements: 48 } }
  const wall = { ...ROW, guid: 'w', type: 'Wall', elementId: 'AW-01', action: 'delete' as const }
  render(<ChangeKinds rows={[story, wall]} isDrawn />)
  const gone = screen.getByTestId('cad-deletes').textContent
  expect(gone).toContain('2. OG')
  expect(gone).toContain('48')
  expect(gone).not.toContain('AW-01')
})

it('keeps the count of kinds where new things of the project are not named below', () => {
  const made = (type: string, elementId: string) => ({ ...ROW, type, elementId, action: 'create' as const, kept: true as const })
  render(<ChangeKinds rows={[made('Composite', 'AW 38'), made('Surface', 'Putz weiß')]} isDrawn={false} />)
  expect(screen.getByTestId('cad-kinds').textContent).not.toBe('')
})
