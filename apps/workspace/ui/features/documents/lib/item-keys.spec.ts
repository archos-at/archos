import { expect, test } from 'vitest'
import { itemKeyAction } from './item-keys'

const press = (key: string, held: Partial<Parameters<typeof itemKeyAction>[0]> = {}) =>
  itemKeyAction({ key, altKey: false, ctrlKey: false, metaKey: false, shiftKey: false, ...held })

test('the keys of a file or a folder', () => {
  expect(press('F2')).toBe('rename')
  expect(press('Delete')).toBe('delete')
  expect(press('Backspace', { metaKey: true })).toBe('delete')
  expect(press('Backspace')).toBeNull()
  expect(press('Delete', { shiftKey: true })).toBeNull()
})
