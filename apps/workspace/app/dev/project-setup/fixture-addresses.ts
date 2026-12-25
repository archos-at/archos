import { FIXTURE_LOCATION } from '@/app/dev/_fixtures/project-intake'
import type { GeocodeResult } from '@/lib/geocoding/types'
import type { RegisterSite, SiteResolution, SiteSearchResponse } from '@/lib/site-resolution/wire'

const REGISTER = { id: 'at-bev', referenceDate: '2025-10-01', attribution: '© Österreichisches Adressregister, Stichtagsdaten vom 01.10.2025' }

const VIENNA_AUTHORITY: RegisterSite['authority'] = {
  status: 'decided',
  bodies: [{ authorityId: 'AT-9:ma37', name: 'Magistrat der Stadt Wien, MA 37 Baupolizei', role: 'decides' }],
  rulesetId: 'at-9-competence',
  territoryId: 'AT:gkz:91701',
  citation: '§ 132 BO für Wien',
}

function viennaSite(addressId: string, street: string, postcode: string): RegisterSite {
  return {
    addressId,
    label: `${street}, ${postcode} Wien`,
    country: 'AT',
    state: { territoryId: 'AT-9', name: 'Wien', federalState: 'vienna' },
    municipality: { territoryId: 'AT:gkz:90001', name: 'Wien', code: '90001' },
    locality: 'Wien',
    postcode,
    chain: ['AT:gkz:90001', 'AT-9', 'AT'],
    register: REGISTER,
    authority: VIENNA_AUTHORITY,
  }
}

const REGISTER_SITES: RegisterSite[] = [
  viennaSite('at-bev:6744151', 'Lacknergasse 12', '1170'),
  viennaSite('at-bev:6744152', 'Lacknergasse 12A', '1170'),
  viennaSite('at-bev:6744190', 'Lacknergasse 14', '1170'),
]

const MAP_HITS: GeocodeResult[] = [
  { ...FIXTURE_LOCATION, label: 'Mariahilfer Straße 101, 1060 Wien', lat: 48.1965, lon: 16.3424, postcode: '1060' },
  { ...FIXTURE_LOCATION, label: 'Mariahilfer Straße 103, 1060 Wien', lat: 48.1963, lon: 16.3419, postcode: '1060' },
]

function resolve(q: string): SiteResolution {
  const typed = q.trim()
  const key = typed.toLowerCase()
  const candidates = key.startsWith('lackner') ? REGISTER_SITES.filter((site) => site.label.toLowerCase().startsWith(key.slice(0, 15))) : []
  const exact = candidates.find((site) => site.label.toLowerCase() === key)
  if (exact) return { status: 'verified', typed, site: exact }
  return { status: 'unverified', typed, reason: candidates.length > 0 ? 'ambiguous' : 'no_register_hit', statedCountry: null, candidates }
}

function search(q: string): SiteSearchResponse {
  const key = q.trim().toLowerCase()
  if (!key.startsWith('lackner')) return { register: true, attribution: REGISTER.attribution, suggestions: [] }
  if (!/\d/.test(key)) {
    const street = { streetName: 'Lacknergasse', postcode: '1170', municipality: 'Wien', locality: 'Wien', state: 'Wien', addressCount: 3 }
    return { register: true, attribution: REGISTER.attribution, suggestions: [{ kind: 'street', street: { ...street, fill: 'Lacknergasse, 1170 Wien', caret: 12 } }] }
  }
  const number = /\d+[a-z]?/.exec(key)?.[0] ?? ''
  const sites = REGISTER_SITES.filter((site) => (site.label.split(',')[0].split(' ').pop() ?? '').toLowerCase().startsWith(number))
  return { register: true, attribution: REGISTER.attribution, suggestions: sites.map((site) => ({ kind: 'address' as const, site })) }
}

const json = (body: unknown): Response => Response.json(body, { status: 200 })

let installed = false

export function installFixtureAddresses(): void {
  if (installed || typeof window === 'undefined') return
  installed = true
  const next = window.fetch.bind(window)
  window.fetch = async (input, init) => {
    const url = new URL(typeof input === 'string' || input instanceof URL ? String(input) : input.url, window.location.origin)
    if (url.pathname === '/api/sites/resolve') return json(resolve(url.searchParams.get('q') ?? ''))
    if (url.pathname === '/api/sites/search') return json(search(url.searchParams.get('q') ?? ''))
    if (url.pathname === '/api/geocode') {
      const key = (url.searchParams.get('q') ?? '').trim().toLowerCase()
      return json({ enabled: true, results: key.startsWith('mariahilf') ? MAP_HITS : [] })
    }
    if (url.pathname === '/api/projects/same-address') return json({ projects: [] })
    const site = /^\/api\/projects\/[^/]+\/site$/.exec(url.pathname)
    if (site && init?.method === 'POST') {
      const body = JSON.parse(String(init.body ?? '{}')) as { addressId?: string; typed?: string }
      const picked = REGISTER_SITES.find((entry) => entry.addressId === body.addressId)
      const resolution = picked ? { status: 'verified', typed: picked.label, site: picked } : resolve(body.typed ?? '')
      return json({ resolution, profileVersion: 2 })
    }
    return next(input, init)
  }
}
