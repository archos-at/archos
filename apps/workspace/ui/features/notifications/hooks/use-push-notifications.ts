'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { PushPreferences, PushPreferencesPatch } from '@/lib/inbox/push-categories'
import { applyPushPreferencesPatch, DEFAULT_PUSH_PREFERENCES } from '@/lib/inbox/push-categories'
import {
  classifyPushSupport,
  currentSubscription,
  deviceOfSubscription,
  forgetThisDevice,
  PushPermissionError,
  readCapabilities,
  registrationBody,
  subscribeThisDevice,
  type PushSupport,
} from '@/lib/push/browser'
import { pushClient, type PushClient } from '@/lib/push/client'
import type { PushDeviceView } from '@/lib/push/types'

export type PushPhase = 'loading' | 'off' | 'unsupported' | 'needs-install' | 'denied' | 'ready'

export type PushActionError = 'enable' | 'remove' | 'preferences' | null

export interface UsePushNotificationsResult {
  phase: PushPhase
  thisDeviceOn: boolean
  devices: PushDeviceView[]
  /** Until it is `ready`, `devices` and `thisDeviceOn` say nothing about this person. */
  deviceList: 'loading' | 'ready' | 'failed'
  thisDeviceId: string | null
  preferences: PushPreferences
  /** False until they were read: what `preferences` holds before that is a default and not the person's own. */
  preferencesKnown: boolean
  busy: boolean
  error: PushActionError
  enable: () => Promise<void>
  disable: () => Promise<void>
  removeDevice: (id: string) => Promise<void>
  updatePreferences: (patch: PushPreferencesPatch) => Promise<void>
}

function phaseOf(support: PushSupport): PushPhase {
  if (support === 'granted' || support === 'default') return 'ready'
  return support
}

export function usePushNotifications(client: PushClient = pushClient): UsePushNotificationsResult {
  const [phase, setPhase] = useState<PushPhase>('loading')
  const [devices, setDevices] = useState<PushDeviceView[]>([])
  const [deviceList, setDeviceList] = useState<UsePushNotificationsResult['deviceList']>('loading')
  const [endpoint, setEndpoint] = useState<string | null>(null)
  const [preferences, setPreferences] = useState<PushPreferences>(DEFAULT_PUSH_PREFERENCES)
  const [preferencesKnown, setPreferencesKnown] = useState(false)
  const [publicKey, setPublicKey] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<PushActionError>(null)
  const alive = useRef(true)
  const savedPreferences = useRef<PushPreferences>(DEFAULT_PUSH_PREFERENCES)
  const rulesQueue = useRef<Promise<unknown>>(Promise.resolve())
  const rulesPending = useRef(0)

  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])

  const load = useCallback(async () => {
    try {
      const [config, prefs] = await Promise.all([client.config(), client.getPreferences()])
      if (!alive.current) return
      savedPreferences.current = prefs
      setPreferences(prefs)
      setPreferencesKnown(true)
      if (!config.enabled) {
        setPhase('off')
        return
      }
      setPublicKey(config.publicKey)
      const support = classifyPushSupport(readCapabilities())
      setPhase(phaseOf(support))
      const [list, subscription] = await Promise.all([
        client.listDevices(),
        support === 'granted' || support === 'default' ? currentSubscription() : Promise.resolve(null),
      ])
      if (!alive.current) return
      setDevices(list)
      setEndpoint(subscription?.endpoint ?? null)
      setDeviceList('ready')
    } catch {
      if (!alive.current) return
      setPhase((current) => (current === 'loading' ? 'off' : current))
      setDeviceList('failed')
    }
  }, [client])

  useEffect(() => {
    void load()
  }, [load])

  const thisDevice = useMemo(
    () => (endpoint ? (devices.find((device) => device.endpoint === endpoint) ?? null) : null),
    [devices, endpoint]
  )

  const run = useCallback(async (kind: Exclude<PushActionError, null>, action: () => Promise<void>) => {
    setBusy(true)
    setError(null)
    try {
      await action()
    } catch (cause) {
      if (!alive.current) return
      if (cause instanceof PushPermissionError) {
        setPhase(classifyPushSupport(readCapabilities()) === 'denied' ? 'denied' : 'ready')
      } else {
        setError(kind)
      }
    } finally {
      if (alive.current) setBusy(false)
    }
  }, [])

  const enable = useCallback(
    () =>
      run('enable', async () => {
        if (!publicKey) throw new Error('no public key')
        const subscription = await subscribeThisDevice(publicKey)
        const device = await client.registerDevice(registrationBody(subscription))
        if (!alive.current) return
        setEndpoint(subscription.endpoint)
        setDevices((current) => [device, ...current.filter((entry) => entry.id !== device.id)])
      }),
    [client, publicKey, run]
  )

  const disable = useCallback(
    () =>
      run('remove', async () => {
        await forgetThisDevice(client)
        if (!alive.current) return
        setEndpoint(null)
        setDevices(await client.listDevices())
      }),
    [client, run]
  )

  const removeDevice = useCallback(
    (id: string) =>
      run('remove', async () => {
        const subscription = await currentSubscription()
        const isThis = deviceOfSubscription(devices, subscription)?.id === id
        await client.removeDevice(id)
        if (isThis) await subscription?.unsubscribe().catch(() => false)
        if (!alive.current) return
        if (isThis) setEndpoint(null)
        setDevices((current) => current.filter((device) => device.id !== id))
      }),
    [client, devices, run]
  )

  // One request at a time, and the answer is shown once none is waiting: an earlier one must not undo a later click.
  const updatePreferences = useCallback(
    (patch: PushPreferencesPatch) =>
      run('preferences', async () => {
        setPreferences((current) => applyPushPreferencesPatch(current, patch))
        rulesPending.current += 1
        const request = rulesQueue.current.then(() => client.updatePreferences(patch))
        rulesQueue.current = request.catch(() => undefined)
        try {
          savedPreferences.current = await request
        } finally {
          rulesPending.current -= 1
          if (rulesPending.current === 0 && alive.current) setPreferences(savedPreferences.current)
        }
      }),
    [client, run]
  )

  return {
    phase,
    thisDeviceOn: thisDevice !== null,
    devices,
    deviceList,
    thisDeviceId: thisDevice?.id ?? null,
    preferences,
    preferencesKnown,
    busy,
    error,
    enable,
    disable,
    removeDevice,
    updatePreferences,
  }
}

export async function refreshRegisteredDevice(client: PushClient = pushClient): Promise<void> {
  const subscription = await currentSubscription()
  if (!subscription) return
  const device = deviceOfSubscription(await client.listDevices(), subscription)
  if (device) await client.registerDevice(registrationBody(subscription))
}
