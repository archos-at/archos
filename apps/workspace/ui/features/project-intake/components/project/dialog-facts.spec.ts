/**
 * @vitest-environment node
 */
import { describe, expect, test, vi } from 'vitest'
import { FIXTURE_DESCRIPTION, FIXTURE_LOCATION, INTAKE_WAITING } from '@/app/dev/_fixtures/project-intake'
import type { IntakeView, Suggestion } from '@/lib/project-intake/types'
import { dialogFacts } from './dialog-facts'
import { factDecisions } from './dialog-facts-section'
import { saveFacts, siteBody } from './save-facts'
import type { SiteResolutionClient } from '@/lib/site-resolution/client'
import type { RegisterSite } from '@/lib/site-resolution/wire'

const item = (key: string, display: string, state: Suggestion['state'] = 'confirmed'): Suggestion => ({
  key,
  baseKey: key,
  buildingId: null,
  label: key,
  value: display,
  display,
  state,
  evidence: [],
  alternatives: [],
  decisive: false,
})

const withItems = (view: IntakeView, items: Suggestion[]): IntakeView => ({ ...view, groups: [{ stage: 'A', title: 'Projektbasis', items }] })

describe('dialogFacts', () => {
  test("a project just created: the geocoder's address with its Gemeinde and Bundesland, and the dialog's description", () => {
    expect(dialogFacts(INTAKE_WAITING)).toEqual({
      address: FIXTURE_LOCATION.label,
      addressCheck: 'map',
      registerDate: null,
      registerAddressId: null,
      municipality: 'Wien',
      federalState: 'Wien',
      federalStateSuggested: false,
      description: FIXTURE_DESCRIPTION,
    })
  })

  test('an address a person changed hides the Gemeinde of the old hit; the profile names the Bundesland', () => {
    const view = withItems(INTAKE_WAITING, [item('site_address', 'Hauptplatz 1, 3100 St. Pölten'), item('federal_state', 'Niederösterreich', 'suggested')])
    expect(dialogFacts(view)).toMatchObject({
      address: 'Hauptplatz 1, 3100 St. Pölten',
      municipality: null,
      federalState: 'Niederösterreich',
      federalStateSuggested: true,
    })
  })

  test('an address the register confirmed is checked, with its reference date and the Gemeinde the register named', () => {
    const address: Suggestion = {
      ...item('site_address', 'Herrengasse 16, 8010 Graz'),
      evidence: [{ kind: 'register', addressId: 'at-bev:1', label: 'Herrengasse 16, 8010 Graz', referenceDate: '2025-10-01', resolvedAt: '2026-12-01T00:00:00.000Z' }],
    }
    const view = withItems(
      { ...INTAKE_WAITING, location: null, readingProgress: { ...INTAKE_WAITING.readingProgress, site: { ...INTAKE_WAITING.readingProgress.site, municipality: 'Graz', source: 'register' } } },
      [address]
    )
    expect(dialogFacts(view)).toMatchObject({ address: 'Herrengasse 16, 8010 Graz', addressCheck: 'register', registerDate: '2025-10-01', registerAddressId: 'at-bev:1', municipality: 'Graz' })
  })

  test('a typed address no register confirmed is marked as typed, never as checked', () => {
    const view = withItems({ ...INTAKE_WAITING, location: null }, [item('site_address', 'Hauptplatz 1, St. Pölten', 'suggested')])
    expect(dialogFacts(view)).toMatchObject({ addressCheck: 'typed', registerDate: null })
  })

  test("the profile's description wins over the dialog's", () => {
    expect(dialogFacts(withItems(INTAKE_WAITING, [item('context_description', 'Neubau eines Kindergartens')])).description).toBe('Neubau eines Kindergartens')
  })

  test('nothing typed in the dialog reads as nothing', () => {
    expect(dialogFacts({ ...INTAKE_WAITING, groups: [], location: null, description: null })).toEqual({
      address: null,
      addressCheck: null,
      registerDate: null,
      registerAddressId: null,
      municipality: null,
      federalState: null,
      federalStateSuggested: false,
      description: null,
    })
  })
})

describe('factDecisions', () => {
  const before = { address: FIXTURE_LOCATION.label, description: FIXTURE_DESCRIPTION }

  test('nothing changed, nothing sent', () => {
    expect(factDecisions(before, { address: { text: FIXTURE_LOCATION.label, place: null }, description: FIXTURE_DESCRIPTION })).toEqual([])
  })

  test('a typed address is the address alone; the Bundesland stays the reading’s to find', () => {
    expect(factDecisions(before, { address: { text: ' Hauptplatz 1, St. Pölten ', place: null }, description: FIXTURE_DESCRIPTION })).toEqual([
      { key: 'site_address', action: 'answer', value: 'Hauptplatz 1, St. Pölten' },
    ])
  })

  test('a chosen hit brings its Land and Bundesland along', () => {
    const place = { ...FIXTURE_LOCATION, label: 'Hauptplatz 1, 3100 St. Pölten', federalState: 'lower_austria', state: 'Niederösterreich' }
    expect(factDecisions({ address: null, description: null }, { address: { text: place.label, place }, description: '' })).toEqual([
      { key: 'site_address', action: 'answer', value: place.label },
      { key: 'country', action: 'answer', value: 'at' },
      { key: 'federal_state', action: 'answer', value: 'lower_austria' },
    ])
  })

  test('a description is written to the profile; emptying a field never erases a value', () => {
    expect(factDecisions(before, { address: { text: '', place: null }, description: 'Zubau' })).toEqual([
      { key: 'context_description', action: 'answer', value: 'Zubau' },
    ])
  })
})

const SITE = { addressId: 'at-bev:42', label: 'Herrengasse 16, 8010 Graz' } as RegisterSite

function siteClient(answer: 'off' | 'ok' | 'fails' = 'ok'): SiteResolutionClient & { setSite: ReturnType<typeof vi.fn> } {
  return {
    resolve: vi.fn(),
    search: vi.fn(),
    setSite: vi.fn(async () => {
      if (answer === 'fails') throw new Error('500')
      return answer === 'off' ? 'off' : { resolution: { status: 'verified', typed: SITE.label, site: SITE }, profileVersion: 2 }
    }),
  } as unknown as SiteResolutionClient & { setSite: ReturnType<typeof vi.fn> }
}

describe('saveFacts', () => {
  const base = { projectId: 'p1', before: { address: null }, onDecide: vi.fn(async () => true), onRefresh: vi.fn(async () => undefined) }

  test('a register pick sets the site by its id, and the address decisions are left out', async () => {
    const client = siteClient()
    const address = { text: SITE.label, place: null, site: SITE }
    const decisions = factDecisions({ address: null, description: null }, { address, description: '' })
    const onDecide = vi.fn(async () => true)
    const onRefresh = vi.fn(async () => undefined)
    expect(await saveFacts({ ...base, address, decisions, siteClient: client, onDecide, onRefresh })).toBe('saved')
    expect(client.setSite).toHaveBeenCalledWith('p1', { addressId: 'at-bev:42' })
    expect(onDecide).not.toHaveBeenCalled()
    expect(onRefresh).toHaveBeenCalled()
  })

  test('a map hit is sent as typed text, so only the register can confirm it', () => {
    const place = { ...FIXTURE_LOCATION, label: 'Hauptplatz 1, 3100 St. Pölten' }
    expect(siteBody({ text: place.label, place, site: null })).toEqual({ typed: place.label })
  })

  test('without the site feature the address goes the old way, as the person’s answer', async () => {
    const client = siteClient('off')
    const address = { text: 'Hauptplatz 1, St. Pölten', place: null, site: null }
    const decisions = factDecisions({ address: null, description: null }, { address, description: '' })
    const onDecide = vi.fn(async () => true)
    expect(await saveFacts({ ...base, address, decisions, siteClient: client, onDecide })).toBe('saved')
    expect(client.setSite).toHaveBeenCalledWith('p1', { typed: 'Hauptplatz 1, St. Pölten' })
    expect(onDecide).toHaveBeenCalledWith([{ key: 'site_address', action: 'answer', value: 'Hauptplatz 1, St. Pölten' }])
  })

  test('a failed site write saves nothing else and says so', async () => {
    const address = { text: 'Hauptplatz 1, St. Pölten', place: null, site: null }
    const onDecide = vi.fn(async () => true)
    expect(await saveFacts({ ...base, address, decisions: [], siteClient: siteClient('fails'), onDecide })).toBe('failed')
    expect(onDecide).not.toHaveBeenCalled()
  })

  test('a site written and the description refused is a partial save: the view is refreshed and the outcome says so', async () => {
    const address = { text: SITE.label, place: null, site: SITE }
    const decisions = factDecisions({ address: null, description: null }, { address, description: 'Zubau' })
    const onDecide = vi.fn(async () => false)
    const onRefresh = vi.fn(async () => undefined)
    expect(await saveFacts({ ...base, address, decisions, siteClient: siteClient(), onDecide, onRefresh })).toBe('partial')
    expect(onDecide).toHaveBeenCalledWith([{ key: 'context_description', action: 'answer', value: 'Zubau' }])
    expect(onRefresh).toHaveBeenCalled()
  })

  test('a refresh that fails after the site was written still reports what was saved, and never throws', async () => {
    const address = { text: SITE.label, place: null, site: SITE }
    const onRefresh = vi.fn(async () => {
      throw new Error('offline')
    })
    expect(await saveFacts({ ...base, address, decisions: [], siteClient: siteClient(), onRefresh })).toBe('saved')
    const decisions = factDecisions({ address: null, description: null }, { address, description: 'Zubau' })
    expect(await saveFacts({ ...base, address, decisions, siteClient: siteClient(), onDecide: vi.fn(async () => false), onRefresh })).toBe('partial')
    expect(onRefresh).toHaveBeenCalledTimes(2)
  })

  test('an answer call that throws after the site was written is a partial save', async () => {
    const address = { text: SITE.label, place: null, site: SITE }
    const decisions = factDecisions({ address: null, description: null }, { address, description: 'Zubau' })
    const onDecide = vi.fn(async (): Promise<boolean> => {
      throw new Error('500')
    })
    expect(await saveFacts({ ...base, address, decisions, siteClient: siteClient(), onDecide })).toBe('partial')
  })

  test('without the site feature a refused answer is a plain failure', async () => {
    const address = { text: 'Hauptplatz 1, St. Pölten', place: null, site: null }
    const decisions = factDecisions({ address: null, description: null }, { address, description: '' })
    const onRefresh = vi.fn(async () => undefined)
    expect(await saveFacts({ ...base, address, decisions, siteClient: siteClient('off'), onDecide: vi.fn(async () => false), onRefresh })).toBe('failed')
    expect(onRefresh).not.toHaveBeenCalled()
  })
})
