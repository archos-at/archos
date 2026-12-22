import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { holdSignedOutRequests } from './hold-signed-out-requests'
import { endSignInWait, isWaitingForSignIn } from './sign-in-wait'
import { SIGNED_OUT_HEADER } from './signed-out-answer'

const refusal = () => new Response('Failed to fetch', { status: 401, headers: { [SIGNED_OUT_HEADER]: '1' } })

let signedIn: boolean
let release: () => void
const server = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => (signedIn ? new Response('saved') : refusal()))

const act = (isActive: boolean) => vi.stubGlobal('navigator', { ...navigator, userActivation: { isActive } })

function typeInto(field: HTMLInputElement, value: string): void {
  field.value = value
  field.dispatchEvent(new Event('input', { bubbles: true }))
}

beforeEach(() => {
  signedIn = false
  server.mockClear()
  vi.stubGlobal('fetch', server)
  release = holdSignedOutRequests()
})

afterEach(() => {
  endSignInWait('postponed')
  release()
  document.body.replaceChildren()
  vi.unstubAllGlobals()
})

it('holds what a person saves while signed out, and sends the same request once they are signed in again', async () => {
  act(true)
  const saving = window.fetch('/app/projects', { method: 'POST', body: 'Wohnhaus' })
  await vi.waitFor(() => expect(isWaitingForSignIn()).toBe(true))

  signedIn = true
  endSignInWait('signed-in')

  expect(await (await saving).text()).toBe('saved')
  expect(server.mock.calls.map(([, init]) => init?.body)).toEqual(['Wohnhaus', 'Wohnhaus'])
})

it('asks again when the sign-in did not bring the session back', async () => {
  act(true)
  const saving = window.fetch('/app/projects', { method: 'POST' })
  await vi.waitFor(() => expect(isWaitingForSignIn()).toBe(true))
  endSignInWait('signed-in')
  await vi.waitFor(() => expect(server).toHaveBeenCalledTimes(2))
  await vi.waitFor(() => expect(isWaitingForSignIn()).toBe(true))
  endSignInWait('postponed')
  expect((await saving).status).toBe(401)
})

it('hands a page’s save its refusal, and an API call the network error it had before, when the person postpones', async () => {
  act(true)
  const page = window.fetch('/app/projects', { method: 'POST' })
  const api = window.fetch('/api/projects/p1', { method: 'PATCH' })
  const failed = expect(api).rejects.toThrow('Failed to fetch')
  await vi.waitFor(() => expect(isWaitingForSignIn()).toBe(true))
  await vi.waitFor(() => expect(server).toHaveBeenCalledTimes(2))
  endSignInWait('postponed')
  expect((await page).status).toBe(401)
  await failed
})

it('leaves background requests alone, so they never interrupt anybody', async () => {
  act(false)
  await expect(window.fetch('/api/inbox')).rejects.toThrow('Failed to fetch')
  expect((await window.fetch('/app/projects', { method: 'POST' })).status).toBe(401)
  expect(isWaitingForSignIn()).toBe(false)
})

it('asks before anything reloads a page that holds typed text, and not once that text is gone', async () => {
  act(false)
  const field = document.body.appendChild(document.createElement('input'))
  typeInto(field, 'Wohnhaus')
  const check = window.fetch('/app/projects', { method: 'POST' })
  await vi.waitFor(() => expect(isWaitingForSignIn()).toBe(true))
  endSignInWait('postponed')
  await check

  field.remove()
  await window.fetch('/app/projects', { method: 'POST' })
  expect(isWaitingForSignIn()).toBe(false)
})

it('lets the router open the sign-in for a jump to another page', async () => {
  act(true)
  expect((await window.fetch('/app/inbox', { headers: { rsc: '1' } })).status).toBe(401)
  expect(isWaitingForSignIn()).toBe(false)
})
