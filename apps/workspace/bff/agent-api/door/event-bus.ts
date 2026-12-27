import 'server-only'

import { AsyncLocalStorage } from 'node:async_hooks'
import type { ServerEvent, ServerEventBus } from '@modelcontextprotocol/server'
import { userChannel } from '@/lib/events/bus'
import { DOOR_EVENTS_TOPIC, INBOX_URI, doorEventSchema } from '@/lib/realtime/door-events'
import { publish, subscribe } from '@/lib/realtime/hub'
import type { EventEnvelope } from '@/lib/events/types'

interface Listener {
  readonly organizationId: string
  readonly userId: string
}

const listening = new AsyncLocalStorage<Listener>()

export function listeningAs<T>({ organizationId, userId }: Listener, work: () => T): T {
  return listening.run({ organizationId, userId }, work)
}

const inboxChanged = (payload: unknown): boolean => (payload as EventEnvelope | null)?.event?.kind === 'inbox.changed'

export class DoorEventBus implements ServerEventBus {
  publish(event: ServerEvent): void {
    const parsed = doorEventSchema.safeParse(event)
    if (!parsed.success) return
    void publish(DOOR_EVENTS_TOPIC, parsed.data)
  }

  subscribe(deliver: (event: ServerEvent) => void): () => void {
    const listener = listening.getStore()
    if (!listener) return () => undefined
    const releaseInbox = subscribe(userChannel(listener.userId), (payload) => {
      if (inboxChanged(payload)) deliver({ kind: 'resource_updated', uri: INBOX_URI })
    })
    const releaseDoor = subscribe(DOOR_EVENTS_TOPIC, (payload) => {
      const parsed = doorEventSchema.safeParse(payload)
      if (!parsed.success || parsed.data.organizationId !== listener.organizationId) return
      const event = parsed.data
      deliver(event.kind === 'resource_updated' ? { kind: 'resource_updated', uri: event.uri } : { kind: 'resources_list_changed' })
    })
    return () => {
      releaseInbox()
      releaseDoor()
    }
  }
}
