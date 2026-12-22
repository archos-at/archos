// @vitest-environment node
import { describe, expect, test } from 'vitest'
import { newlineEdit } from './composer-newline'

const at = (text: string) => {
  const caret = text.indexOf('|')
  const value = text.replace('|', '')
  return newlineEdit(value, caret, caret)
}

describe('newlineEdit', () => {
  test('a new line in a list item starts the next item', () => {
    expect(at('Drei Punkte:\n- Fenster|')).toEqual({ from: 22, to: 22, insert: '\n- ' })
    expect(at('  * Dach|')).toEqual({ from: 8, to: 8, insert: '\n  * ' })
  })

  test('a numbered item counts on', () => {
    expect(at('1. Fenster\n2. Dach|')).toEqual({ from: 18, to: 18, insert: '\n3. ' })
    expect(at('9) Keller|')).toEqual({ from: 9, to: 9, insert: '\n10) ' })
  })

  test('a new line on an empty item ends the list', () => {
    expect(at('- Fenster\n- |')).toEqual({ from: 10, to: 12, insert: '' })
  })

  test('plain text, a caret inside the marker, or a selection keep the ordinary line break', () => {
    expect(at('Zeile eins|')).toBeNull()
    expect(at('-| Fenster')).toBeNull()
    expect(at('Gedanke - Strich|')).toBeNull()
    expect(newlineEdit('- Fenster', 2, 5)).toBeNull()
  })
})
