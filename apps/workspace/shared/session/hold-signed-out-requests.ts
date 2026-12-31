import { actBehindARequest, watchActs } from './person-acts'
import { pageOwner } from './page-owner'
import { failWhenServerIsAway } from './server-is-away'
import { mayAskToSignIn, waitForSignIn } from './sign-in-wait'
import { SIGNED_OUT_HEADER } from './signed-out-answer'
import { pageHoldsTypedText, watchTypedText } from './typed-text'

const ROUTER_FETCH_HEADER = 'rsc'

type Fetch = typeof window.fetch

function opensAPage(input: RequestInfo | URL, init?: RequestInit): boolean {
  const headers = init?.headers ?? (input instanceof Request ? input.headers : undefined)
  return new Headers(headers).has(ROUTER_FETCH_HEADER)
}

function asksTheApi(input: RequestInfo | URL): boolean {
  const address = input instanceof Request ? input.url : input
  return new URL(address, window.location.href).pathname.startsWith('/api/')
}

function unheld(input: RequestInfo | URL, answer: Response): Response {
  if (asksTheApi(input)) throw new TypeError('Failed to fetch')
  return answer
}

let sendUnheld: Fetch | null = null

export const fetchUnheld: Fetch = (input, init) => (sendUnheld ?? window.fetch)(input, init)

const personIsActing = (): boolean => navigator.userActivation?.isActive ?? false

function holding(send: Fetch): Fetch {
  return async function fetchOnceSignedIn(input, init) {
    if (opensAPage(input, init)) return failWhenServerIsAway(await send(input, init))
    const actedAt = actBehindARequest()
    const acting = personIsActing()
    for (;;) {
      const answer = await send(input instanceof Request ? input.clone() : input, init)
      if (!answer.headers.has(SIGNED_OUT_HEADER)) return answer
      if (pageOwner() === null || !mayAskToSignIn({ actedAt, unlessPostponed: acting || pageHoldsTypedText() })) return unheld(input, answer)
      if ((await waitForSignIn()) === 'postponed') return unheld(input, answer)
    }
  }
}

export function holdSignedOutRequests(): () => void {
  const original = window.fetch
  sendUnheld = original.bind(window)
  const held = holding(sendUnheld)
  window.fetch = held
  const unwatch = [watchTypedText(), watchActs()]
  return () => {
    for (const stop of unwatch) stop()
    sendUnheld = null
    if (window.fetch === held) window.fetch = original
  }
}
