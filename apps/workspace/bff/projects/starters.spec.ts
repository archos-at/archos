import { describe, expect, test } from 'vitest'
import { startersFrom } from './starters'

const read = (filename: string, documentType: string | null, more: object = {}) => ({
  filename,
  displayName: null,
  finding: 'Etwas steht darin.',
  documentType,
  superseded: false,
  ...more,
})

describe('the questions a project starts with', () => {
  test('three at most, a different kind each while there is one', () => {
    const starters = startersFrom([
      read('Protokoll Juni.pdf', 'meeting_minutes'),
      read('Protokoll Mai.pdf', 'meeting_minutes'),
      read('Boden.pdf', 'soil_report'),
      read('Bescheid.pdf', 'permit'),
      read('EG.pdf', 'submission_drawing'),
    ])
    expect(starters).toEqual([
      { kind: 'decisions', documentName: 'Protokoll Juni.pdf' },
      { kind: 'conditions', documentName: 'Bescheid.pdf' },
      { kind: 'requirements', documentName: 'Boden.pdf' },
    ])
  })

  test('two of a kind only when no other kind is left', () => {
    const starters = startersFrom([read('a.pdf', 'photo'), read('b.pdf', null), read('c.pdf', 'permit')])
    expect(starters.map(({ documentName }) => documentName)).toEqual(['c.pdf', 'a.pdf', 'b.pdf'])
  })

  test('nothing about a file nobody read, or one a newer revision replaced', () => {
    expect(startersFrom([read('a.pdf', 'permit', { finding: null }), read('b.pdf', 'permit', { superseded: true })])).toEqual([])
  })
})
