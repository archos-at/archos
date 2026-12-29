import { z } from 'zod'

const THE_OFFICE = 'office'

export const FILE_SERVER_CHANNEL_KEY = `file-server:${THE_OFFICE}`
export const parseFileServerChannelId = (id: string): { office: true } | null => (id === THE_OFFICE ? { office: true } : null)
export const fileServerTopic = (organizationId: string): string => `rt:file-server:${organizationId}`

/** Only that something changed: what it is, everybody asks with their own rights. */
export const fileServerEventSchema = z.object({ kind: z.literal('file-server.changed') })
export type FileServerEvent = z.infer<typeof fileServerEventSchema>
