import { expect, it, vi } from 'vitest'
import { MARK_CLIENT } from './use-mark-answer'
import { createInboxClient } from '@/lib/inbox/client'

it('finishing an entry still arrives when the page closes before its undo has run out', async () => {
  const send = vi.fn<typeof fetch>(async () => new Response('{}', { status: 500 }))
  await createInboxClient(send as never).archive('item-1').catch(() => undefined)
  vi.stubGlobal('fetch', send)
  await MARK_CLIENT.update('doc', 'mark', { status: 'resolved' }).catch(() => undefined)
  vi.unstubAllGlobals()
  expect(send.mock.calls.map(([, init]) => init?.keepalive)).toEqual([true, true])
})
