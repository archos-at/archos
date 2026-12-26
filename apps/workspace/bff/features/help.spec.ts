import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { asFeatureId, asUseCaseId, featureHelp, helpEntries, otherFeaturesHelp, useCasesHelp } from './help'
import { FEATURE_IDS, featureOf, type FeatureId } from './map'
import { USE_CASE_IDS } from './use-cases'

const EVERY_FLAG = [...new Set(FEATURE_IDS.flatMap((id) => featureOf(id).flags ?? []))]
const everything = { featureFlags: EVERY_FLAG }
const page = (id: FeatureId, projectId: string | null = 'p1') => featureHelp(everything, id, { locale: 'de', projectId })!

beforeEach(() => vi.stubEnv('REQUIRE_AUTH', 'true'))
afterEach(() => vi.unstubAllEnvs())

describe('the pages of the help', () => {
  it('holds one for every feature an office has, and none for one it has not switched on', () => {
    expect(FEATURE_IDS.filter((id) => !page(id))).toEqual([])
    expect(featureHelp({ featureFlags: [] }, 'docs.measure', { locale: 'de', projectId: null })).toBeUndefined()
    expect(featureHelp({ featureFlags: [] }, 'docs.measure_scale', { locale: 'de', projectId: null })).toBeUndefined()
  })

  it('names a control in a step by the words the app shows on it', () => {
    expect(page('docs.measure').steps.flat()).toContainEqual({ control: 'Messen' })
    expect(featureHelp(everything, 'docs.measure', { locale: 'en', projectId: null })!.steps.flat()).toContainEqual({ control: 'Measure' })
  })

  it('leads into the open project, and to the projects when none is open', () => {
    expect(page('docs.measure').opens).toBe('/app/projects/p1/files')
    expect(page('docs.measure', null).opens).toBe('/app/projects')
    expect(page('memory.personal', null).opens).toBe('/app/memory')
    expect(page('person.help').opens).toBeUndefined()
  })

  it('names the whole on the page of a part, and the parts on the page of the whole', () => {
    expect(page('model.check').partOf?.href).toBe('/app/help/features/model/viewer')
    expect(page('model.viewer').parts.map(({ href }) => href)).toContain('/app/help/features/model/check')
    expect(page('model.check').related.map(({ href }) => href)).not.toContain('/app/help/features/model/viewer')
  })

  it('lists every held feature under a use case or after them', () => {
    const listed = [
      ...useCasesHelp(everything, 'de').flatMap(({ features }) => features.flatMap((each) => [each.href, ...each.parts.map(({ href }) => href)])),
      ...otherFeaturesHelp(everything, 'de').map(({ href }) => href),
    ]
    expect(FEATURE_IDS.map((id) => page(id).href).filter((href) => !listed.includes(href))).toEqual([])
    expect(helpEntries(everything, 'de')).toHaveLength(FEATURE_IDS.length + USE_CASE_IDS.length)
  })

  it('knows its own ids alone', () => {
    expect(asFeatureId('docs.measure')).toBe('docs.measure')
    expect(asFeatureId('docs.nothing')).toBeUndefined()
    expect(asUseCaseId('features')).toBeUndefined()
  })
})
