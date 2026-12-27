// @disk-inputs: tests/fixtures/ifc/sample-building.ifc
/**
 * @vitest-environment node
 */

import { sql } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { closeDb } from '@/lib/db'
import { completeBimModel, startBimModel } from './extraction-repository'
import { bimQuerySchema, runBimQuery } from './query'
import { loadBimRuleInputs, saveBimRuleInputs } from './repository'
import { platform, seedDocument, seedQueryFixture, type QueryFixture } from './query.fixtures'
import { BIM_SUBJECTS } from './readings'
import { subjectOf } from './readings.fixtures'
import { buildStoredRuleInputs } from './rule-inputs'

const url = process.env.TEST_DATABASE_URL

describe.skipIf(!url)('BIM compliance, profile and revision comparison against live Postgres', () => {
  let fx: QueryFixture

  beforeAll(async () => {
    fx = await seedQueryFixture()
  }, 120_000)

  afterAll(async () => {
    await closeDb()
  })

  const run = (request: Parameters<typeof runBimQuery>[0]) =>
    runBimQuery(request, { modelId: fx.modelId, organizationId: fx.ORG })

  it('refuses to overwrite a projection written while it was working', async () => {
    const truncationFlag = async (): Promise<boolean | undefined> => {
      const raw = await loadBimRuleInputs(fx.modelId, fx.ORG)
      return raw && typeof raw === 'object' && 'truncated' in raw
        ? Boolean((raw as { truncated: unknown }).truncated)
        : undefined
    }

    const original = await loadBimRuleInputs(fx.modelId, fx.ORG)
    expect(original).not.toBeNull()
    expect(await truncationFlag()).toBe(false)

    await saveBimRuleInputs(fx.modelId, fx.ORG, buildStoredRuleInputs([], true), null)
    expect(await truncationFlag()).toBe(false)

    await saveBimRuleInputs(fx.modelId, fx.ORG, buildStoredRuleInputs([], true), original)
    expect(await truncationFlag()).toBe(true)

    await platform(
      'restore the fixture projection',
      sql`UPDATE bim_models SET rule_inputs = ${JSON.stringify(original)}::jsonb WHERE id = ${fx.modelId}::uuid`
    )
    expect(await truncationFlag()).toBe(false)
  })

  it('reads every subject over the whole element set', async () => {
    const result = await run(bimQuerySchema.parse({ op: 'compliance' }))
    expect(result.compliance).toHaveLength(BIM_SUBJECTS.length)
    const fire = subjectOf(result.compliance ?? [], 'oib2-fire-resistance-load-bearing')
    expect(fire.read).toBeGreaterThan(0)
    expect(fire.readings[0]?.reading).toContain('Feuerwiderstand')
    expect(result.summary).toContain('kein Urteil')
  })

  it('derives project facts from the model, each with its evidence', async () => {
    const result = await run({ op: 'profile' })
    const suggestions = result.profileSuggestions ?? []
    const storeys = suggestions.find((entry) => entry.name === 'storeys_above_ground')
    expect(storeys?.value).toBe(2)
    expect(storeys?.key).toBe('storeys_above_ground@bldgN')
    expect(storeys?.evidence).toContain('Erdgeschoss')
    expect(suggestions.find((entry) => entry.name === 'escape_level_m')?.confidence).toBe('medium')
  })

  it('compares two revisions by GlobalId', async () => {
    const result = await runBimQuery(
      { op: 'compare', baseModelId: fx.modelId, limit: 20_000 },
      { modelId: fx.revisionModelId, organizationId: fx.ORG }
    )
    const comparison = result.comparison
    expect(comparison?.added.map((entry) => entry.name)).toEqual(['Fluchttuer OG'])
    expect(comparison?.removed.map((entry) => entry.name)).toEqual(['Innenwand OG'])
    expect(comparison?.changed).toHaveLength(1)
    expect(comparison?.changed[0].name).toBe('Aussenwand Nord')
    expect(comparison?.changed[0].changes).toContainEqual({
      field: 'Pset_WallCommon.FireRating',
      before: 'REI 90',
      after: 'REI 30',
      delta: null,
    })
    expect(result.summary).toContain('1 neu, 1 entfallen, 1 geändert')
  })

  it('reports no element as new or gone only because a cut comparison did not reach it', async () => {
    const compared = async (limit: number) => {
      const { comparison } = await runBimQuery(
        { op: 'compare', baseModelId: fx.modelId, limit },
        { modelId: fx.revisionModelId, organizationId: fx.ORG }
      )
      return comparison!
    }
    const whole = await compared(20_000)
    const named = (entries: { name: string | null }[]) => entries.map((entry) => entry.name)
    expect(whole.truncated).toBe(false)

    for (let limit = 1; limit < whole.totals.base; limit += 1) {
      const cut = await compared(limit)
      expect(cut.truncated, `limit ${limit}`).toBe(true)
      expect(named(whole.added), `limit ${limit}`).toEqual(expect.arrayContaining(named(cut.added)))
      expect(named(whole.removed), `limit ${limit}`).toEqual(expect.arrayContaining(named(cut.removed)))
    }
  })

  it('reads the corrected file after a same-name re-upload, not the memoised one', async () => {
    const { elements, ...summary } = fx.index
    const documentId = await seedDocument(fx.ORG, 'wiederhochgeladen.ifc')
    const extract = async (fireRating: string): Promise<string> => {
      const started = await startBimModel({ organizationId: fx.ORG, projectId: fx.PLACED_PROJECT, documentId })
      await completeBimModel({
        run: started,
        organizationId: fx.ORG,
        summary,
        elements: elements.map((element) =>
          element.name === 'Aussenwand Nord'
            ? {
                ...element,
                properties: {
                  ...element.properties,
                  Pset_WallCommon: { ...element.properties.Pset_WallCommon, FireRating: fireRating },
                },
              }
            : element
        ),
        files: { indexFileId: null, sourceFileId: null, digestFileId: null },
      })
      return started.modelId
    }
    const ratedOnlyThirty = async (id: string): Promise<number> => {
      const result = await runBimQuery(bimQuerySchema.parse({ op: 'compliance' }), {
        modelId: id,
        organizationId: fx.ORG,
      })
      return subjectOf(result.compliance ?? [], 'oib2-fire-resistance-load-bearing')
        .readings.filter(({ reading }) => reading.includes('REI 30'))
        .reduce((sum, { total }) => sum + total, 0)
    }

    const first = await extract('REI 90')
    const before = await ratedOnlyThirty(first)
    const second = await extract('REI 30')

    expect(second).toBe(first)
    expect(await ratedOnlyThirty(second)).toBeGreaterThan(before)
  })

})
