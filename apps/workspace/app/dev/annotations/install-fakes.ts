import { fakeFetch } from './fake-annotation-api'
import { FakeTurnSocket, isTurnSocket } from './fake-turn-socket'
import { RoomEventSource } from './room-event-source'

if (typeof window !== 'undefined' && process.env.NODE_ENV === 'development') {
  const w = window as unknown as { __annotationsShim?: boolean; EventSource: unknown }
  if (!w.__annotationsShim) {
    w.__annotationsShim = true
    w.EventSource = RoomEventSource
    window.WebSocket = new Proxy(window.WebSocket, {
      construct: (target, args: ConstructorParameters<typeof WebSocket>) =>
        isTurnSocket(args[0]) ? new FakeTurnSocket(String(args[0])) : Reflect.construct(target, args),
    })
    const real = window.fetch.bind(window)
    window.fetch = fakeFetch(real)
  }
}
