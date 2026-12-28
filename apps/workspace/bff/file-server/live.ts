import 'server-only'
import { publish } from '@/lib/realtime/hub'
import { fileServerTopic, type FileServerEvent } from './live-events'

export const serverTopic = (serverId: string): string => `file-server:server:${serverId}`
export const callTopic = (callId: string): string => `file-server:call:${callId}`
export const keepTopic = (projectId: string, pathKey: string): string => `file-server:keep:${projectId}:${pathKey}`

export const tellOffice = (organizationId: string): Promise<void> => publish(fileServerTopic(organizationId), { kind: 'file-server.changed' } satisfies FileServerEvent)
export const wake = (topic: string): Promise<void> => publish(topic, { kind: 'wake' })
