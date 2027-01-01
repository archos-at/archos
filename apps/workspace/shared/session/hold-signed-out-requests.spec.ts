import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { holdSignedOutRequests } from './hold-signed-out-requests'
import { setPageOwner } from './page-owner'
import { endSignInWait, signInWait } from './sign-in-wait'
import { SIGNED_OUT_HEADER } from './signed-out-answer'

const refusal = () => new Response('Failed to fetch', { status: 401, headers: { [SIGNED_OUT_HEADER]: '1' } })

const isAsking = (): boolean => signInWait() === 'asking'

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
  setPageOwner({ userId: 'user_anna', organizationId: 'org_berger' })
  server.mockClear()
  vi.stubGlobal('fetch', server)
  release = holdSignedOutRequests()
})

afterEach(() => {
  setPageOwner(null)
  endSignInWait('signed-in')
  release()
  document.body.replaceChildren()
  vi.unstubAllGlobals()
})

it('holds what a person saves while signed out, and sends the same request once they are signed in again', async () => {
  act(true)
  const saving = window.fetch('/app/projects', { method: 'POST', body: 'Wohnhaus' })
  await vi.waitFor(() => expect(isAsking()).toBe(true))

  signedIn = true
  endSignInWait('signed-in')

  expect(await (await saving).text()).toBe('saved')
  expect(server.mock.calls.map(([, init]) => init?.body)).toEqual(['Wohnhaus', 'Wohnhaus'])
})

it('asks nobody to sign in who was not signed in on this page, whatever they click', async () => {
  setPageOwner(null)
  act(true)
  expect((await window.fetch('/app/projects', { method: 'POST' })).status).toBe(401)
  expect(isAsking()).toBe(false)
})

it('asks again when the sign-in did not bring the session back', async () => {
  act(true)
  const saving = window.fetch('/app/projects', { method: 'POST' })
  await vi.waitFor(() => expect(isAsking()).toBe(true))
  endSignInWait('signed-in')
  await vi.waitFor(() => expect(server).toHaveBeenCalledTimes(2))
  await vi.waitFor(() => expect(isAsking()).toBe(true))
  endSignInWait('postponed')
  expect((await saving).status).toBe(401)
})

it('hands a page’s save its refusal, and an API call the network error it had before, when the person postpones', async () => {
  act(true)
  const page = window.fetch('/app/projects', { method: 'POST' })
  const api = window.fetch('/api/projects/p1', { method: 'PATCH' })
  const failed = expect(api).rejects.toThrow('Failed to fetch')
  await vi.waitFor(() => expect(isAsking()).toBe(true))
  await vi.waitFor(() => expect(server).toHaveBeenCalledTimes(2))
  endSignInWait('postponed')
  expect((await page).status).toBe(401)
  await failed
})

it('leaves background requests alone, so they never interrupt anybody', async () => {
  act(false)
  await expect(window.fetch('/api/inbox')).rejects.toThrow('Failed to fetch')
  expect((await window.fetch('/app/projects', { method: 'POST' })).status).toBe(401)
  expect(isAsking()).toBe(false)
})

it('asks before anything reloads a page that holds typed text, and not once that text is gone', async () => {
  act(false)
  const field = document.body.appendChild(document.createElement('input'))
  typeInto(field, 'Wohnhaus')
  const check = window.fetch('/app/projects', { method: 'POST' })
  await vi.waitFor(() => expect(isAsking()).toBe(true))
  endSignInWait('postponed')
  await check

  field.remove()
  await window.fetch('/app/projects', { method: 'POST' })
  expect(isAsking()).toBe(false)
})

it('lets the router open the sign-in for a jump to another page', async () => {
  act(true)
  expect((await window.fetch('/app/inbox', { headers: { rsc: '1' } })).status).toBe(401)
  expect(isAsking()).toBe(false)
})

function draft(): HTMLInputElement {
  const field = document.body.appendChild(document.createElement('input'))
  typeInto(field, 'Wohnhaus')
  return field
}

it('stays postponed for every background poll, though text is typed on meanwhile', async () => {
  const field = draft()
  let asked = 0
  for (let poll = 0; poll < 5; poll++) {
    act(poll > 0)
    typeInto(field, `Wohnhaus ${poll}`)
    field.click()
    const answered = window.fetch('/api/inbox').catch(() => null)
    await Promise.race([answered, vi.waitFor(() => expect(isAsking()).toBe(true))])
    if (isAsking()) {
      asked++
      endSignInWait('postponed')
    }
    await answered
  }
  expect(asked).toBe(1)
  expect(signInWait()).toBe('postponed')
})

it('asks again when the person presses a control after postponing, but not for the press that postponed', async () => {
  draft()
  const button = document.body.appendChild(document.createElement('button'))
  button.addEventListener('click', () => endSignInWait('postponed'), { once: true })
  button.click()
  await window.fetch('/api/inbox').catch(() => null)
  expect(isAsking()).toBe(false)

  await new Promise((resolve) => setTimeout(resolve, 5))
  button.click()
  const saving = window.fetch('/app/projects', { method: 'POST' })
  await vi.waitFor(() => expect(isAsking()).toBe(true))
  signedIn = true
  endSignInWait('signed-in')
  expect((await saving).status).toBe(200)
  expect(signInWait()).toBe('none')
})

it.each([
  ['Enter', {}, true],
  ['Shift and Enter, a new line', { shiftKey: true }, false],
  ['Enter that picks a word from an input method', { isComposing: true }, false],
])('knows after postponing whether %s is something the person did', async (_what, keys, asks) => {
  const composer = document.body.appendChild(document.createElement('textarea'))
  endSignInWait('postponed')
  await new Promise((resolve) => setTimeout(resolve, 5))
  composer.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, ...keys }))
  const sending = window.fetch('/api/conversations', { method: 'POST' }).catch(() => null)
  await vi.waitFor(() => expect(server).toHaveBeenCalled())
  await new Promise((resolve) => setTimeout(resolve, 5))
  expect(isAsking()).toBe(asks)
  endSignInWait('postponed')
  await sending
})

describe('a page the router opens', () => {
  const open = () => window.fetch('/app/projects', { headers: { rsc: '1' } })

  it.each([502, 503, 504])('counts as unreachable when it is answered with %i, so Next holds the jump', async (status) => {
    server.mockResolvedValueOnce(new Response('no healthy upstream', { status }))
    await expect(open()).rejects.toThrow(TypeError)
  })

  it.each([401, 403, 404, 500])('gets the answer it was given when that is %i', async (status) => {
    server.mockResolvedValueOnce(new Response(null, { status }))
    expect((await open()).status).toBe(status)
  })

  it('leaves the same status alone on everything the router does not open', async () => {
    server.mockResolvedValueOnce(new Response(null, { status: 503 }))
    expect((await window.fetch('/api/health')).status).toBe(503)
    server.mockResolvedValueOnce(new Response(null, { status: 503 }))
    expect((await window.fetch('/app/projects', { method: 'POST', headers: { 'next-action': 'a1' } })).status).toBe(503)
  })
})
