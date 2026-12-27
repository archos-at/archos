import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ORG_PERMISSIONS, PROJECT_PERMISSIONS } from '@/lib/authz/permissions'
import { asFeatureId, asUseCaseId, featureHelp, helpEntries, otherFeaturesHelp, helpByUseCase } from './help'
import type { Holder } from './held'
import { helpOfFeature } from './help-paths'
import { FEATURE_IDS, featureOf, lineageOf, type FeatureId } from './map'
import { USE_CASE_IDS } from './use-cases'

const EVERY_FLAG = [...new Set(FEATURE_IDS.flatMap((id) => featureOf(id).flags ?? []))]
const EVERYTHING = [...Object.values(ORG_PERMISSIONS), ...Object.values(PROJECT_PERMISSIONS)]
const everything: Holder = { featureFlags: EVERY_FLAG, may: new Set(EVERYTHING) }
const PAGES = FEATURE_IDS.filter((id) => !featureOf(id).retired)
const page = (id: FeatureId, inside: Holder | null = everything) => featureHelp(everything, id, { locale: 'de', project: inside && { id: 'p1', holder: inside } })!

beforeEach(() => vi.stubEnv('REQUIRE_AUTH', 'true'))
afterEach(() => vi.unstubAllEnvs())

describe('the pages of the help', () => {
  it('holds one for every feature an office has, and none for one it has not switched on', () => {
    expect(PAGES.filter((id) => !page(id))).toEqual([])
    expect(featureHelp({ ...everything, featureFlags: [] }, 'docs.measure', { locale: 'de', project: null })).toBeUndefined()
    expect(featureHelp({ ...everything, featureFlags: [] }, 'docs.measure_scale', { locale: 'de', project: null })).toBeUndefined()
  })

  /** Every link of every page a person can open. */
  const linksFor = (reader: Holder): string[] => {
    const useCases = helpByUseCase(reader, 'de')
    const pages = PAGES.flatMap((id) => featureHelp(reader, id, { locale: 'de', project: { id: 'p1', holder: reader } }) ?? [])
    return [
      ...useCases.flatMap(({ href, features }) => [href, ...features.flatMap((each) => [each.href, ...each.parts.map((part) => part.href)])]),
      ...otherFeaturesHelp(reader, 'de').map(({ href }) => href),
      ...helpEntries(reader, 'de').map(({ href }) => href),
      ...pages.flatMap(({ useCases: of, partOf, parts, related }) => [...of, ...parts, ...related, ...(partOf ? [partOf] : [])].map(({ href }) => href)),
    ]
  }

  it.each(EVERY_FLAG)('names nothing that needs %s to an office without it, on any page', (flag) => {
    const reader = { ...everything, featureFlags: EVERY_FLAG.filter((each) => each !== flag) }
    const without = PAGES.filter((id) => lineageOf(id).some((each) => featureOf(each).flags?.includes(flag)))
    const links = linksFor(reader)
    expect(without.filter((id) => links.includes(helpOfFeature(id)) || featureHelp(reader, id, { locale: 'de', project: { id: 'p1', holder: reader } }))).toEqual([])
  })

  it('names nothing to a person who may only read what others with more rights use', () => {
    const reader: Holder = { ...everything, may: new Set(['project:view', 'project:chat']) }
    const without = PAGES.filter((id) => lineageOf(id).some((each) => featureOf(each).needs))
    const links = linksFor(reader)
    expect(without).toContain('office.admin')
    expect(without.filter((id) => links.includes(helpOfFeature(id)) || featureHelp(reader, id, { locale: 'de', project: { id: 'p1', holder: reader } }))).toEqual([])
  })

  it('leads to pages that open, whatever the reader has', () => {
    for (const reader of [everything, { featureFlags: [], may: new Set<string>() }]) {
      const open = new Set(helpEntries(reader, 'de').map(({ href }) => href))
      expect(linksFor(reader).filter((href) => !open.has(href))).toEqual([])
    }
  })

  it('has no page for what nobody can start any more', () => {
    expect(featureHelp(everything, 'chat.research', { locale: 'de', project: null })).toBeUndefined()
  })

  it('names a control in a step by the words the app shows on it', () => {
    expect(page('docs.measure').steps.flat()).toContainEqual({ control: 'Messen' })
    expect(featureHelp(everything, 'docs.measure', { locale: 'en', project: null })!.steps.flat()).toContainEqual({ control: 'Measure' })
  })

  it('leads into the open project, and to the projects when none is open', () => {
    expect(page('docs.measure').opens).toBe('/app/projects/p1/files')
    expect(page('docs.measure', null).opens).toBe('/app/projects')
    expect(page('memory.personal', null).opens).toBe('/app/memory')
    expect(page('person.help').opens).toBeUndefined()
  })

  it('leads to the projects rather than into one where the reader may not use it', () => {
    const readsOnly: Holder = { ...everything, may: new Set(['project:view']) }
    expect(page('projects.usage', readsOnly).opens).toBe('/app/projects')
    expect(page('docs.filing', readsOnly).opens).toBe('/app/projects')
  })

  it('opens the archive import where an office without a project mailbox has it', () => {
    const reader = { ...everything, featureFlags: EVERY_FLAG.filter((flag) => flag !== 'inbound-mail') }
    expect(featureHelp(reader, 'mail.archive_import', { locale: 'de', project: { id: 'p1', holder: reader } })?.opens).toBe('/app/projects/p1/files')
  })

  it('explains the office to whoever may invite people', () => {
    expect(featureHelp({ featureFlags: [], may: new Set(['org:members:manage']) }, 'office.admin', { locale: 'de', project: null })).toBeDefined()
  })

  it('names the whole on the page of a part, and the parts on the page of the whole', () => {
    expect(page('model.check').partOf?.href).toBe('/app/help/features/model/viewer')
    expect(page('model.viewer').parts.map(({ href }) => href)).toContain('/app/help/features/model/check')
    expect(page('model.check').related.map(({ href }) => href)).not.toContain('/app/help/features/model/viewer')
  })

  it('lists every held feature under a use case or after them', () => {
    const listed = [
      ...helpByUseCase(everything, 'de').flatMap(({ features }) => features.flatMap((each) => [each.href, ...each.parts.map(({ href }) => href)])),
      ...otherFeaturesHelp(everything, 'de').map(({ href }) => href),
    ]
    expect(PAGES.map((id) => page(id).href).filter((href) => !listed.includes(href))).toEqual([])
    expect(helpEntries(everything, 'de')).toHaveLength(PAGES.length + USE_CASE_IDS.length)
  })

  it('knows its own ids alone', () => {
    expect(asFeatureId('docs.measure')).toBe('docs.measure')
    expect(asFeatureId('docs.nothing')).toBeUndefined()
    expect(asUseCaseId('features')).toBeUndefined()
  })
})
