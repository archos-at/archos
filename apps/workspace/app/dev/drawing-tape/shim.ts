import { fakeFetch } from '../annotations/fake-annotation-api'
import { FakeTurnSocket, isTurnSocket } from '../annotations/fake-turn-socket'
import { FILE } from '../annotations/fixtures'
import { RoomEventSource } from '../annotations/room-event-source'
import { tapeFetch } from './fake-tape-api'

export function installTapeShim(tool: string | null): void {
  if (typeof window === 'undefined' || process.env.NODE_ENV !== 'development') return
  const w = window as unknown as { __tapeShim?: boolean; EventSource: unknown }
  if (w.__tapeShim) return
  w.__tapeShim = true
  w.EventSource = RoomEventSource
  window.WebSocket = new Proxy(window.WebSocket, {
    construct: (target, args: ConstructorParameters<typeof WebSocket>) =>
      isTurnSocket(args[0]) ? new FakeTurnSocket(String(args[0])) : Reflect.construct(target, args),
  })
  const real = window.fetch.bind(window)
  window.fetch = tapeFetch(fakeFetch(real))
  const url = new URL(window.location.href)
  if (!url.searchParams.has('review') && url.searchParams.get('variant') !== 'preview') {
    url.searchParams.set('review', '1')
    url.searchParams.set('doc', FILE.id)
    if (tool) url.searchParams.set('tool', tool)
    window.history.replaceState(null, '', url)
  }
}
