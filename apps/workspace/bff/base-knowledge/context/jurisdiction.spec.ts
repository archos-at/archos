import { describe, expect, it } from 'vitest'

import { resolveJurisdiction } from './jurisdiction'
import type { KnowledgeContext } from './wire'

const context = {
  gate: { state: 'core', leaves: [] },
  sources: [
    {
      key: 'at-ris',
      revisionId: 'r1',
      country: 'AT',
      config: {
        lookup: {
          territory: {
            names: { 'AT-6': 'Steiermark', 'AT-9': 'Wien' },
            choices: ['Wien', 'Steiermark'],
            aliases: { styria: 'Steiermark', stmk: 'Steiermark' },
          },
        },
      },
    },
  ],
} as unknown as KnowledgeContext

describe('resolveJurisdiction', () => {
  it.each([
    ['Steiermark', 'AT-6', 'Steiermark'],
    ['styria', 'AT-6', 'Steiermark'],
    ['Stmk', 'AT-6', 'Steiermark'],
    ['AT-6', 'AT-6', 'Steiermark'],
    ['wien', 'AT-9', 'Wien'],
  ])('resolves %s by its canonical name, alias or territory id', (token, territoryId, name) => {
    expect(resolveJurisdiction(context, token)).toMatchObject({
      ok: true,
      jurisdiction: { territoryId, name },
    })
  })

  it('refuses an unknown name with the accepted candidates', () => {
    const result = resolveJurisdiction(context, 'Atlantis')

    expect(result).toMatchObject({ ok: false, reason: 'unknown' })
    if (result.ok) throw new Error('expected refusal')
    expect(result.message).toContain('Steiermark')
    expect(result.message).toContain('Wien')
    expect(result.candidates.map((candidate) => candidate.territoryId)).toEqual(expect.arrayContaining(['AT-6', 'AT-9']))
  })

  it('refuses an ambiguous token with every matching Land', () => {
    const ambiguous = {
      ...context,
      sources: [
        {
          ...context.sources![0]!,
          config: {
            lookup: {
              territory: {
                names: { 'AT-1': 'Steiermark', 'AT-2': 'Steiermark' },
                choices: ['Steiermark'],
                aliases: {},
              },
            },
          },
        },
      ],
    } as unknown as KnowledgeContext
    const result = resolveJurisdiction(ambiguous, 'Steiermark')

    expect(result).toMatchObject({ ok: false, reason: 'ambiguous' })
    if (result.ok) throw new Error('expected refusal')
    expect(result.candidates).toHaveLength(2)
    expect(result.message).toContain('matches more than one Land')
  })

  it('says when the context carries no jurisdiction record', () => {
    const empty = { gate: { state: 'core', leaves: [] }, sources: [] } as unknown as KnowledgeContext
    expect(resolveJurisdiction(empty, 'Steiermark')).toMatchObject({
      ok: false,
      reason: 'unavailable',
      candidates: [],
    })
  })
})
