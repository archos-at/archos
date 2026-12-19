import { TextEncoder, TextDecoder } from 'util'
import { BroadcastChannel } from 'node:worker_threads'
import { domNodePrototypes, restoreAsFirstSeen } from './dom-baseline'

globalThis.TextEncoder = TextEncoder
globalThis.TextDecoder = TextDecoder as typeof globalThis.TextDecoder

class InertEventSource {
  static readonly CONNECTING = 0
  static readonly OPEN = 1
  static readonly CLOSED = 2

  readonly CONNECTING = InertEventSource.CONNECTING
  readonly OPEN = InertEventSource.OPEN
  readonly CLOSED = InertEventSource.CLOSED

  readonly url: string
  readonly withCredentials = false
  readyState = InertEventSource.CONNECTING

  onopen: ((event: Event) => void) | null = null
  onmessage: ((event: MessageEvent) => void) | null = null
  onerror: ((event: Event) => void) | null = null

  constructor(url: string | URL) {
    this.url = String(url)
  }

  addEventListener(): void {}
  removeEventListener(): void {}
  dispatchEvent(): boolean {
    return false
  }
  close(): void {
    this.readyState = InertEventSource.CLOSED
  }
}

if (typeof globalThis.EventSource === 'undefined') {
  globalThis.EventSource = InertEventSource as unknown as typeof globalThis.EventSource
}

if (typeof globalThis.BroadcastChannel === 'undefined') {
  globalThis.BroadcastChannel = BroadcastChannel as unknown as typeof globalThis.BroadcastChannel
}

for (const prototype of domNodePrototypes()) restoreAsFirstSeen(prototype)
