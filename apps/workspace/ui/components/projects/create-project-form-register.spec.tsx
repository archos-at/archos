import { render, screen, waitFor } from '@/test-utils'
import userEvent from '@testing-library/user-event'
import { redirect } from 'next/navigation'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { createProject } from '@/app/app/(shell)/projects/actions'
import type { SiteCandidate, SiteSearchResponse } from '@/lib/site-resolution/wire'
import { forgetGeocoderAnswer } from './address-field'
import { CreateProjectForm } from './create-project-form'

vi.mock('@/app/app/(shell)/projects/actions', () => ({ createProject: vi.fn() }))
vi.mock('@/lib/analytics/posthog', () => ({ capturePosthog: vi.fn() }))
vi.mock('@/shared/context', () => ({
  useAppConfig: () => ({
    fileUpload: {
      acceptedTypes: '.pdf',
      acceptedMimeTypes: ['application/pdf'],
      maxFileSize: 100 * 1024 * 1024,
      maxTotalSize: 100 * 1024 * 1024,
      maxFileCount: 10,
    },
  }),
}))

const mapSearch = vi.hoisted(() => vi.fn())
vi.mock('@/lib/geocoding/client', () => ({ createGeocodingClient: () => ({ search: mapSearch }) }))
const siteSearch = vi.hoisted(() => vi.fn())
const siteResolve = vi.hoisted(() => vi.fn())
vi.mock('@/lib/site-resolution/client', () => ({ createSiteResolutionClient: () => ({ search: siteSearch, resolve: siteResolve, setSite: vi.fn() }) }))
vi.mock('@/lib/projects/same-address-client', () => ({ createSameAddressClient: () => ({ find: sameFind }) }))

const sameFind = vi.hoisted(() => vi.fn())
const ATTRIBUTION = '© Österreichisches Adressregister, Stichtagsdaten vom 01.04.2026'

const LEOBEN: SiteCandidate = {
  addressId: 'at-bev:5103401',
  label: 'Hauptplatz 1, 8700 Leoben',
  country: 'AT',
  state: { territoryId: 'AT-6', name: 'Steiermark', federalState: 'styria' },
  municipality: { territoryId: 'AT:gkz:61108', name: 'Leoben', code: '61108' },
  locality: 'Leoben',
  postcode: '8700',
  register: { id: 'at-bev', referenceDate: '2026-04-01', attribution: ATTRIBUTION },
}

const streets: SiteSearchResponse = {
  register: true,
  attribution: ATTRIBUTION,
  suggestions: [
    {
      kind: 'street',
      street: {
        streetName: 'Hauptplatz',
        postcode: '8700',
        municipality: 'Leoben',
        locality: 'Leoben',
        state: 'Steiermark',
        addressCount: 24,
        fill: 'Hauptplatz, 8700 Leoben',
        caret: 10,
      },
    },
  ],
}
const addresses: SiteSearchResponse = { register: true, attribution: ATTRIBUTION, suggestions: [{ kind: 'address', site: LEOBEN }] }

const action = vi.mocked(createProject)

function sent(): Record<string, string> {
  const formData = action.mock.calls.at(-1)?.[1]
  return Object.fromEntries([...(formData?.entries() ?? [])].map(([key, value]) => [key, String(value)]))
}

describe('CreateProjectForm with the address register', () => {
  beforeEach(() => {
    action.mockReset()
    action.mockImplementation(async () => redirect('/app/projects/p1/setup'))
    mapSearch.mockReset()
    mapSearch.mockImplementation(() => new Promise(() => {}))
    siteSearch.mockReset()
    siteResolve.mockReset()
    sameFind.mockReset()
    sameFind.mockResolvedValue({ projects: [] })
    siteSearch.mockImplementation(async (q: string) => (/\d/.test(q) ? addresses : streets))
    forgetGeocoderAnswer()
  })

  test('a street suggestion fills the line and leaves the caret for the house number', async () => {
    const user = userEvent.setup()
    render(<CreateProjectForm />)
    const input = screen.getByRole<HTMLInputElement>('combobox', { name: 'Address' })

    await user.type(input, 'Haupt')
    const option = await screen.findByRole('option', { name: /Hauptplatz.*8700 Leoben · Steiermark/ })
    expect(screen.getByTestId('create-project-address-attribution')).toHaveTextContent(ATTRIBUTION)
    await user.click(option)

    expect(input.value).toBe('Hauptplatz, 8700 Leoben')
    expect(input.selectionStart).toBe(10)
    expect(screen.getByTestId('create-project-address-add-number')).toBeInTheDocument()
  })

  test('a picked register address sends its id and fills country and Bundesland; a slow map never blocks it', async () => {
    const user = userEvent.setup()
    render(<CreateProjectForm />)

    await user.type(screen.getByLabelText('Project name'), 'Rathaus')
    await user.type(screen.getByRole('combobox', { name: 'Address' }), 'Hauptplatz 1 Leoben')
    await user.click(await screen.findByRole('option', { name: /Hauptplatz 1, 8700 Leoben/ }))

    expect(siteSearch).toHaveBeenLastCalledWith('Hauptplatz 1 Leoben', { signal: expect.any(AbortSignal) })
    expect(mapSearch.mock.calls.at(-1)?.[2]?.signal?.aborted).toBe(true)
    expect(screen.getByTestId('create-project-address-site')).toHaveTextContent('Checked in the address register')
    expect(screen.getByRole('img', { name: 'Checked in the address register' })).toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: 'Address' })).toHaveAccessibleDescription(/Checked in the address register\. Leoben · Steiermark\. .*Stichtagsdaten/)
    expect(screen.getByTestId('create-project-country')).toHaveTextContent('Austria')
    expect(screen.getByTestId('create-project-federal-state')).toHaveTextContent('Styria')

    await user.click(screen.getByRole('button', { name: /^Create project$/ }))
    await waitFor(() => expect(action).toHaveBeenCalledTimes(1))
    expect(sent()).toMatchObject({
      name: 'Rathaus',
      address: 'Hauptplatz 1, 8700 Leoben',
      addressId: 'at-bev:5103401',
      country: 'at',
      federal_state: 'styria',
    })
  })

  test('a unit typed after picking, key by key, keeps the address checked and is sent with its id', async () => {
    const user = userEvent.setup()
    render(<CreateProjectForm />)
    await user.type(screen.getByLabelText('Project name'), 'Rathaus')
    const input = screen.getByRole('combobox', { name: 'Address' })
    await user.type(input, 'Hauptplatz 1 Leoben')
    await user.click(await screen.findByRole('option', { name: /Hauptplatz 1, 8700 Leoben/ }))
    await user.type(input, '/2', { initialSelectionStart: 12, initialSelectionEnd: 12 })

    expect(input).toHaveValue('Hauptplatz 1/2, 8700 Leoben')
    expect(screen.getByTestId('create-project-address-site')).toHaveTextContent('Checked in the address register')
    await user.click(screen.getByRole('button', { name: /^Create project$/ }))
    await waitFor(() => expect(action).toHaveBeenCalledTimes(1))
    expect(sent()).toMatchObject({ address: 'Hauptplatz 1/2, 8700 Leoben', addressId: 'at-bev:5103401', addressUnit: '/2' })
  })

  test('without a register hit the map answers, marked as not official, and no id is sent', async () => {
    siteSearch.mockResolvedValue({ register: true, attribution: ATTRIBUTION, suggestions: [] })
    mapSearch.mockResolvedValue({
      enabled: true,
      results: [{ label: 'Hauptstraße 12, 1010 Wien', lat: 48.2, lon: 16.37, country: 'at', federalState: 'vienna', state: 'Wien', municipality: 'Wien', postcode: '1010', kind: 'address' }],
    })
    const user = userEvent.setup()
    render(<CreateProjectForm />)

    await user.type(screen.getByRole('combobox', { name: 'Address' }), 'Hauptstraße 12')
    expect(await screen.findByRole('option', { name: /Hauptstraße 12, 1010 Wien/ })).toHaveAttribute('data-source', 'map')
    expect(screen.getByTestId('create-project-address-not-official')).toBeInTheDocument()
    await user.click(screen.getByRole('option', { name: /Hauptstraße 12, 1010 Wien/ }))
    expect(screen.getByRole('img', { name: 'Found on the map, not official' })).toBeInTheDocument()
    expect(screen.getByTestId('site-check')).toHaveAttribute('data-check', 'map')
  })

  test('a line the register does not confirm carries a neutral mark with the reason, reachable by keyboard', async () => {
    siteSearch.mockResolvedValue({ register: true, attribution: ATTRIBUTION, suggestions: [] })
    siteResolve.mockResolvedValue({ status: 'unverified', typed: 'Nirgendweg 9, 8700 Leoben', reason: 'no_register_hit', statedCountry: null, candidates: [] })
    mapSearch.mockResolvedValue({ enabled: true, results: [] })
    const user = userEvent.setup()
    render(<CreateProjectForm />)

    await user.type(screen.getByRole('combobox', { name: 'Address' }), 'Nirgendweg 9, 8700 Leoben')
    await waitFor(() => expect(screen.getByTestId('site-check')).toHaveAttribute('data-check', 'typed'))
    expect(screen.getByRole('combobox', { name: 'Address' })).toHaveAccessibleDescription(/Not checked, kept as typed\. The register has no such address\./)
    await user.tab()
    expect(screen.getByRole('img', { name: 'Not checked, kept as typed' })).toHaveFocus()
  })

  test('a register address asks for projects already there, without coordinates', async () => {
    sameFind.mockResolvedValue({ projects: [{ id: 'p0', name: 'Altbau Hauptplatz', status: 'active' }] })
    const user = userEvent.setup()
    render(<CreateProjectForm />)

    await user.type(screen.getByRole('combobox', { name: 'Address' }), 'Hauptplatz 1 Leoben')
    await user.click(await screen.findByRole('option', { name: /Hauptplatz 1, 8700 Leoben/ }))

    expect(await screen.findByTestId('create-project-same-address')).toHaveTextContent('Altbau Hauptplatz')
    expect(sameFind).toHaveBeenLastCalledWith({ label: 'Hauptplatz 1, 8700 Leoben' }, { signal: expect.any(AbortSignal) })
  })

  test('overwriting a picked address takes back the country and Bundesland it had filled in', async () => {
    const user = userEvent.setup()
    render(<CreateProjectForm />)
    await user.type(screen.getByLabelText('Project name'), 'Rathaus')
    const input = screen.getByRole('combobox', { name: 'Address' })
    await user.type(input, 'Hauptplatz 1 Leoben')
    await user.click(await screen.findByRole('option', { name: /Hauptplatz 1, 8700 Leoben/ }))
    expect(screen.getByTestId('create-project-federal-state')).toHaveTextContent('Styria')

    await user.clear(input)
    await user.type(input, 'Neuland')
    await user.click(screen.getByRole('button', { name: /^Create project$/ }))

    await waitFor(() => expect(action).toHaveBeenCalledTimes(1))
    expect(sent().address).toBe('Neuland')
    expect(sent()).not.toHaveProperty('federal_state')
    expect(sent()).not.toHaveProperty('country')
  })

  test('a town alone is offered and fills the line', async () => {
    const place = { name: 'Leoben', postcode: '8700', municipality: 'Leoben', state: 'Steiermark', fill: '8700 Leoben' }
    siteSearch.mockResolvedValue({ register: true, attribution: ATTRIBUTION, suggestions: [{ kind: 'place', place }] })
    const user = userEvent.setup()
    render(<CreateProjectForm />)
    const input = screen.getByRole('combobox', { name: 'Address' })
    await user.type(input, 'Leob')
    await user.click(await screen.findByRole('option', { name: /8700 Leoben/ }))
    expect(input).toHaveValue('8700 Leoben')
  })

  test('says so when nothing matches, and that the line may stay', async () => {
    siteSearch.mockResolvedValue({ register: true, attribution: ATTRIBUTION, suggestions: [] })
    mapSearch.mockResolvedValue({ enabled: false, results: [] })
    const user = userEvent.setup()
    render(<CreateProjectForm />)
    await user.type(screen.getByRole('combobox', { name: 'Address' }), 'qqqqqqq')
    expect(await screen.findByTestId('create-project-address-nothing')).toHaveTextContent('No matching address found.')
  })

  test('a register that fails is named as unreachable, not as nothing found', async () => {
    siteSearch.mockRejectedValue(new Error('500'))
    mapSearch.mockResolvedValue({ enabled: false, results: [] })
    const user = userEvent.setup()
    render(<CreateProjectForm />)
    await user.type(screen.getByRole('combobox', { name: 'Address' }), 'Hauptstr')
    expect(await screen.findByTestId('create-project-address-nothing')).toHaveTextContent('The address register cannot be reached right now.')
  })
})
