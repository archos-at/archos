import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@/test-utils'

const router = vi.hoisted(() => ({ replace: vi.fn(), prefetch: vi.fn() }))
vi.mock('next/navigation', async (original) => ({ ...(await original<typeof import('next/navigation')>()), useRouter: () => router }))
vi.mock('@/adapters/auth/use-auth', () => ({ useAuth: () => ({ user: { email: 'anna@office.example' }, signOut: vi.fn() }) }))

import { OrganizationOnboarding } from './organization-onboarding'

const post = vi.fn()
const deviceIn = (timeZone: string) =>
  vi.spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions').mockReturnValue({ timeZone } as Intl.ResolvedDateTimeFormatOptions)
const submit = () => userEvent.click(screen.getByRole('button', { name: 'Create organization' }))

beforeEach(() => {
  deviceIn('Europe/Vienna')
  post.mockReset().mockResolvedValue(Response.json({ organizationId: 'org_1' }))
  vi.stubGlobal('fetch', post)
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('naming a new organization', () => {
  it('suggests the country of the device, so the name is all there is to type', async () => {
    render(<OrganizationOnboarding selfServeDisabled={false} />)
    await userEvent.type(screen.getByLabelText('Organization name'), 'Studio Nord')
    await submit()
    expect(await screen.findByText('Organization created')).toBeInTheDocument()
    expect(JSON.parse(post.mock.calls[0]![1].body)).toEqual({ name: 'Studio Nord', homeCountry: 'AT' })
  })

  it('says that the country is missing when the device names none, instead of a dead button', async () => {
    deviceIn('America/New_York')
    render(<OrganizationOnboarding selfServeDisabled={false} />)
    await userEvent.type(screen.getByLabelText('Organization name'), 'Studio Nord')
    expect(screen.getByRole('button', { name: 'Create organization' })).toBeEnabled()
    await submit()
    expect(await screen.findByText('Choose the country your office is in.')).toBeInTheDocument()
    expect(post).not.toHaveBeenCalled()
  })

  it('can be sent again after a field was corrected', async () => {
    render(<OrganizationOnboarding selfServeDisabled={false} />)
    await submit()
    expect(await screen.findByText('Organization name is required.')).toBeInTheDocument()
    await userEvent.type(screen.getByLabelText('Organization name'), 'Studio Nord')
    expect(screen.queryByText('Organization name is required.')).toBeNull()
    await submit()
    expect(await screen.findByText('Organization created')).toBeInTheDocument()
  })

  it.each([
    ['no connection', () => post.mockRejectedValue(new TypeError('Failed to fetch')), /No connection/],
    ['an expired sign-in', () => post.mockResolvedValue(new Response(null, { status: 401 })), /sign-in has expired/],
  ])('explains %s in the office’s words and keeps what was typed', async (_, arrange, words) => {
    arrange()
    render(<OrganizationOnboarding selfServeDisabled={false} />)
    await userEvent.type(screen.getByLabelText('Organization name'), 'Studio Nord')
    await submit()
    expect(await screen.findByText(words)).toBeInTheDocument()
    expect(screen.getByLabelText('Organization name')).toHaveValue('Studio Nord')
  })

  it('shows an invite-only platform at once, never the form first', () => {
    render(<OrganizationOnboarding selfServeDisabled />)
    expect(screen.getByText('This platform is invite-only')).toBeInTheDocument()
    expect(post).not.toHaveBeenCalled()
  })

  it('puts an office that invited the person before the form, which is one press away', async () => {
    render(<OrganizationOnboarding selfServeDisabled={false} invitations={[{ id: 'inv_1', officeName: 'Studio Nord', email: 'anna@office.example' }]} />)
    expect(screen.getByText('Studio Nord')).toBeInTheDocument()
    expect(screen.queryByLabelText('Organization name')).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: 'Create a new organization instead' }))
    expect(screen.getByLabelText('Organization name')).toBeInTheDocument()
  })

  it('lets an invited person in on an invite-only platform', () => {
    render(<OrganizationOnboarding selfServeDisabled invitations={[{ id: 'inv_1', officeName: 'Studio Nord', email: 'anna@office.example' }]} />)
    expect(screen.getByText('Studio Nord')).toBeInTheDocument()
    expect(screen.queryByText('This platform is invite-only')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Create a new organization instead' })).toBeNull()
  })
})
