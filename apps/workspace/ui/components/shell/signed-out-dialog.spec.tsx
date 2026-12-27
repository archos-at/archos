import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { act, render, screen, waitFor } from '@/test-utils'
import userEvent from '@testing-library/user-event'
import { endSignInWait, signInWait, waitForSignIn } from '@/shared/session/sign-in-wait'
import { SignedOutDialog } from './signed-out-dialog'

vi.mock('@/adapters/auth', () => ({
  useAuth: () => ({ user: { id: 'anna' }, organizationId: 'office' }),
}))

const reload = vi.fn()
const session = vi.fn<() => Promise<Response>>()

beforeEach(() => {
  vi.stubGlobal('fetch', session)
  vi.stubGlobal('location', { ...window.location, href: 'http://localhost/app', reload })
  reload.mockClear()
})

afterEach(() => {
  act(() => endSignInWait('signed-in'))
  vi.unstubAllGlobals()
})

function signedOut(): Promise<string> {
  render(<SignedOutDialog />)
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  let outcome!: Promise<string>
  act(() => {
    outcome = waitForSignIn()
  })
  return outcome
}

const comeBack = (): void => act(() => void window.dispatchEvent(new Event('focus')))

it('says that the person is signed out and opens the sign-in beside the page', () => {
  void signedOut()
  expect(screen.getByRole('dialog', { name: /You are signed out|Sie sind abgemeldet/ })).toBeInTheDocument()
  const link = screen.getByRole('link', { name: /Sign in|Anmelden/ })
  expect(link).toHaveAttribute('target', '_blank')
  expect(link).toHaveAttribute('href', '/api/auth/signin?returnPathname=%2Fauth%2Fsigned-in')
})

it('stays while the person is still signed out, and lets the page carry on once they are back', async () => {
  const outcome = signedOut()
  session.mockResolvedValueOnce(new Response(null, { status: 401 }))
  comeBack()
  await waitFor(() => expect(session).toHaveBeenCalledTimes(1))
  expect(screen.getByRole('dialog')).toBeInTheDocument()

  session.mockResolvedValueOnce(Response.json({ userId: 'anna', organizationId: 'office' }))
  comeBack()
  expect(await outcome).toBe('signed-in')
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  expect(reload).not.toHaveBeenCalled()
})

it.each([
  ['another person', { userId: 'bert', organizationId: 'office' }],
  ['another office', { userId: 'anna', organizationId: 'elsewhere' }],
])('never sends what was typed as %s', async (_who, identity) => {
  const settled = vi.fn()
  void signedOut().then(settled)
  session.mockResolvedValueOnce(Response.json(identity))
  comeBack()
  await waitFor(() => expect(reload).toHaveBeenCalledTimes(1))
  expect(settled).not.toHaveBeenCalled()
})

it('gives the refusal back when the person postpones', async () => {
  const outcome = signedOut()
  await userEvent.click(screen.getByRole('button', { name: /Later|Später/ }))
  expect(await outcome).toBe('postponed')
})

it('notices the sign-in after the person postponed it, without asking again', async () => {
  void signedOut()
  await userEvent.click(screen.getByRole('button', { name: /Later|Später/ }))
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  expect(signInWait()).toBe('postponed')
  session.mockResolvedValueOnce(Response.json({ userId: 'anna', organizationId: 'office' }))
  comeBack()
  await waitFor(() => expect(signInWait()).toBe('none'))
})

it('is not dismissed by the Enter somebody was about to press in their text', async () => {
  void signedOut()
  await waitFor(() => expect(screen.getByRole('dialog')).toHaveFocus())
  await userEvent.keyboard('{Enter}')
  expect(screen.getByRole('dialog')).toBeInTheDocument()
  expect(signInWait()).toBe('asking')
})
