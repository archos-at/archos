// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { answerExportCopy } from '@/i18n/namespaces/answer-export'
import { findingsBlocks } from './findings'

const t = (key: string): string =>
  key
    .split('.')
    .reduce<unknown>(
      (node, part) => (node as Record<string, unknown>)[part],
      answerExportCopy.messages.de
    ) as string

describe('findingsBlocks', () => {
  it('names the section of a text file and no page', () => {
    const items = [{ requirement: 'Frist', grounding: 'sourced', reference: { document: 'Baubesprechung.md', section: 'Fristen', page: 2 }, citations: [1] }]
    const table = findingsBlocks({ items }, t)[1]
    if (table?.kind !== 'table') throw new Error('expected a table')
    expect(table.rows[0]?.[2]?.[0]?.text).toBe('Baubesprechung.md · Fristen [1]')
  })

  it('renders one table with the four columns and one row per finding', () => {
    const blocks = findingsBlocks(
      {
        items: [
          {
            requirement: 'Feuerwiderstand',
            value: 'REI 60',
            status: 'met',
            grounding: 'sourced',
            reference: { document: 'OIB-RL 2', section: 'Tabelle 1b', page: 12 },
            citations: [1],
          },
          {
            requirement: 'Fluchtweg',
            status: 'open',
            grounding: 'derived',
            citations: [],
            comment: 'Fluchtniveau unbekannt.',
          },
        ],
      },
      t
    )
    expect(blocks[0]).toEqual({ kind: 'heading', level: 2, text: 'Befundmatrix' })
    const table = blocks[1]
    expect(table?.kind).toBe('table')
    if (table?.kind !== 'table') throw new Error('expected a table')
    expect(table.head).toEqual(['Anforderung', 'Wert', 'Fundstelle', 'Status'])
    expect(table.rows).toHaveLength(2)
    expect(table.rows[0]?.[2]?.[0]?.text).toBe('OIB-RL 2 · Tabelle 1b · S. 12 [1]')
    expect(table.rows[1]?.[3]?.[0]?.text).toBe('offen (abgeleitet) — Fluchtniveau unbekannt.')
  })

  it('exports nothing for a payload outside the contract', () => {
    expect(findingsBlocks({ items: [] }, t)).toEqual([])
    expect(findingsBlocks(undefined, t)).toEqual([])
  })
})
