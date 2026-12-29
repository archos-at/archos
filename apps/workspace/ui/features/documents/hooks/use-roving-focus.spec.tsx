import { useState } from 'react'
import { expect, test } from 'vitest'
import { render, screen } from '@/test-utils'
import userEvent from '@testing-library/user-event'
import { RovingFocusContext, stopAfterRemoval, useRovingArea, useRovingItem } from './use-roving-focus'

test('the tab stop goes to what takes the place of a removed item, and to the top of another list', () => {
  expect(stopAfterRemoval(['a', 'b', 'c'], ['a', 'c'], 'b')).toBe(1)
  expect(stopAfterRemoval(['a', 'b'], ['a'], 'b')).toBe(0)
  expect(stopAfterRemoval(['a', 'b'], ['x', 'y'], 'b')).toBe(0)
})

function Item({ name, onRemove }: { name: string; onRemove: () => void }) {
  return <button type="button" {...useRovingItem(name)} onClick={onRemove}>{name}</button>
}

function List() {
  const [names, setNames] = useState(['plan', 'section', 'view'])
  const { ref, store } = useRovingArea<HTMLDivElement>('rows')
  return (
    <RovingFocusContext.Provider value={store}>
      <div ref={ref}>{names.map((name) => <Item key={name} name={name} onRemove={() => setNames((held) => held.filter((one) => one !== name))} />)}</div>
    </RovingFocusContext.Provider>
  )
}

test('removing the focused item leaves the focus in the list', async () => {
  render(<List />)
  screen.getByRole('button', { name: 'section' }).focus()
  await userEvent.keyboard('{Enter}')
  expect(screen.getByRole('button', { name: 'view' })).toHaveFocus()
})
