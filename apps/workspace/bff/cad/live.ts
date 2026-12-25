import 'server-only'
import { publish } from '@/lib/realtime/hub'
import { cadTopic, type CadEvent } from './live-events'

export interface CadOwner {
  organizationId: string
  userId: string
}

export const deviceTopic = (deviceId: string): string => `cad:device:${deviceId}`
export const callTopic = (callId: string): string => `cad:call:${callId}`

export const tellPerson = (owner: CadOwner, event: CadEvent): Promise<void> => publish(cadTopic(owner.organizationId, owner.userId), event)
export const wakeDevice = (deviceId: string): Promise<void> => publish(deviceTopic(deviceId), { kind: 'wake' })
export const wakeCaller = (callId: string): Promise<void> => publish(callTopic(callId), { kind: 'wake' })
