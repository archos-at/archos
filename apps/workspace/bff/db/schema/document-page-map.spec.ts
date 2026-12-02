// @disk-inputs: migrations/0289_page_map_storey_codes.down.sql, migrations/0289_page_map_storey_codes.sql, migrations/meta/_journal.json
/**
 * @vitest-environment node
 */

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { constraintClauses, readSql, type SqlStatement, type SqlToken } from '@/test-utils/sql-statements'
import { STOREY_CODE } from '@/lib/sheets/sheet-wire'

const UP = '0289_page_map_storey_codes'
const migration = (file: string) => readSql(join(process.cwd(), 'migrations', file))

const isWord = (token: SqlToken | undefined, word: string) => token?.kind === 'word' && token.text.toUpperCase() === word
const isStorey = (token: SqlToken | undefined) => token?.kind === 'quoted' && token.text === 'storey'

// Each `WHEN "storey" = '<old>' THEN '<new>'` of the statements, as old -> new.
function renamed(statements: SqlStatement[]): Record<string, string> {
  const pairs: Record<string, string> = {}
  for (const { tokens } of statements) {
    tokens.forEach((token, i) => {
      const [column, equals, from, then, to] = tokens.slice(i + 1, i + 6)
      if (isWord(token, 'WHEN') && isStorey(column) && equals?.text === '=' && from?.kind === 'string' && isWord(then, 'THEN') && to?.kind === 'string') {
        pairs[from.text] = to.text
      }
    })
  }
  return pairs
}

const storeyCheck = (statements: SqlStatement[]) => {
  const check = constraintClauses(statements).find((clause) => clause.name === 'document_page_map_storey_known')
  const pattern = check?.check?.find((token) => token.kind === 'string')
  return { action: check?.action, pattern: pattern ? new RegExp(pattern.text) : null }
}

describe('the storey of a mapped page becomes a language-neutral code (migration 0289)', () => {
  it('rewrites each short form the ingest stored to its code, and the way down restores it', () => {
    const up = renamed(migration(`${UP}.sql`))
    expect(up).toEqual({
      KG: 'basement',
      UG: 'lower_ground',
      EG: 'ground',
      OG: 'upper',
      ZG: 'mezzanine',
      DG: 'attic',
    })
    const down = renamed(migration(`${UP}.down.sql`))
    expect(Object.fromEntries(Object.entries(down).map(([code, short]) => [short, code]))).toEqual(up)
  })

  it('guards the column with the same codes the ingest wire takes', () => {
    const { action, pattern } = storeyCheck(migration(`${UP}.sql`))
    expect(action).toBe('ADD')
    for (const value of ['basement', 'lower_ground', 'lower_2', 'ground', 'upper', 'upper_1', 'upper_12', 'mezzanine', 'attic']) {
      expect([value, pattern?.test(value), STOREY_CODE.test(value)]).toEqual([value, true, true])
    }
    for (const value of ['EG', '1. OG', 'upper_0', 'upper_', 'Ground floor', 'ground ']) {
      expect([value, pattern?.test(value), STOREY_CODE.test(value)]).toEqual([value, false, false])
    }
    expect(storeyCheck(migration(`${UP}.down.sql`)).action).toBe('DROP')
  })

  it('is run by the journal', () => {
    const journal = JSON.parse(readFileSync(join(process.cwd(), 'migrations', 'meta/_journal.json'), 'utf8')) as {
      entries: Array<{ tag: string }>
    }
    expect(journal.entries.map((entry) => entry.tag)).toContain(UP)
  })
})
