import 'server-only'
import { randomUUID } from 'node:crypto'
import { ServiceUnavailableError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import type { FileServer, FileServerCall } from '@/lib/db/schema/file-servers'
import { forgetBlobs } from '@/lib/files/blobs'
import { untilAnswered } from '@/lib/realtime/until-answered'
import { insertCall, standingOf, takeCall, type NewCall } from './call-repository'
import { callFailure, disconnectedMeanwhile, noAnswer, refusedFile, saveUnsettled, serverAway, tooManyCalls } from './errors'
import { callTopic, serverTopic, wake } from './live'
import { findServer, isConnected } from './server-repository'
import type { FileServerTool, ToolResult } from './wire'

const CALLS_OF_ONE_SCRIPT = 50
const SCRIPTS_AT_ONCE = 2
const MOST_WAITING = { perPerson: CALLS_OF_ONE_SCRIPT * SCRIPTS_AT_ONCE, perServer: 400 }
const ANSWER_MARGIN_MS = 5_000

export type Asker = Pick<AuthorizedSession, 'organizationId' | 'userId'>

export interface Question<Tool extends FileServerTool> {
  tool: Tool
  arguments: Record<string, unknown>
  file?: NewCall['file']
  timeoutMs: number
  /** The same for every call of a question that goes to several folders. */
  questionId?: string
}

export interface Answered<Tool extends FileServerTool> {
  result: ToolResult<Tool>
  sent: Pick<FileServerCall, 'fileId' | 'fileSize' | 'fileSha256'>
}

export const forgetSent = ({ organizationId }: Pick<Asker, 'organizationId'>, fileId: string | null): Promise<string[]> => forgetBlobs(organizationId, fileId ? [fileId] : [])

const awaySince = ({ lastSeenAt }: FileServer): string => lastSeenAt.toISOString()

async function lastWordOf({ organizationId }: Asker, server: FileServer): Promise<FileServer> {
  return (await findServer(organizationId, server.id)) ?? server
}

/** One question to a server and its answer. When nobody waits any more, it is taken back with every file it brought; words that had arrived by then are answered still, so that they are recorded. */
export async function ask<Tool extends FileServerTool>(asker: Asker, server: FileServer, question: Question<Tool>, signal?: AbortSignal): Promise<Answered<Tool>> {
  if (!isConnected(server, new Date())) throw serverAway(server.name, awaySince(server))
  const askedAt = new Date()
  const deadlineAt = new Date(askedAt.getTime() + question.timeoutMs)
  const placed = await insertCall(
    asker,
    { serverId: server.id, askedBy: asker.userId, tool: question.tool, arguments: question.arguments, questionId: question.questionId ?? randomUUID(), file: question.file, deadlineAt },
    MOST_WAITING
  )
  if (placed === 'too_many') throw tooManyCalls()
  if (placed === 'no_server') throw disconnectedMeanwhile()
  await wake(serverTopic(server.id))

  const ended = await untilAnswered(
    callTopic(placed),
    async () => {
      const standing = await standingOf(asker, placed, new Date())
      return standing === 'open' ? null : standing
    },
    { waitMs: question.timeoutMs + ANSWER_MARGIN_MS, signal }
  ).catch(async (error: unknown) => {
    await takeCall(asker, placed)
    throw error
  })
  const taken = await takeCall(asker, placed)
  if (taken?.call.status === 'running') await wake(serverTopic(server.id))
  if (!taken) throw disconnectedMeanwhile()
  const { call } = taken
  if (taken.content !== null && (!signal?.aborted || call.tool !== 'send')) return { result: JSON.parse(taken.content) as ToolResult<Tool>, sent: call }
  if (call.tool === 'send') await forgetSent(asker, call.fileId)
  if (call.fileRefused) throw refusedFile(call.fileRefused)
  if (call.error) throw callFailure(call.error)
  if (call.tool === 'save' && call.status === 'running') throw saveUnsettled()
  if (signal?.aborted) throw new ServiceUnavailableError('Nobody waited for the answer of the office’s server any more.')
  const last = await lastWordOf(asker, server)
  if (ended === 'away' || last.lastSeenAt < askedAt) throw serverAway(server.name, awaySince(last))
  throw noAnswer(server.name)
}
