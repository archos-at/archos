import 'server-only'
import { ServiceUnavailableError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import type { FileServer, FileServerCallFile } from '@/lib/db/schema/file-servers'
import { forgetBlobs } from '@/lib/files/blobs'
import { untilAnswered } from '@/lib/realtime/until-answered'
import { insertCall, standingOf, takeCall, type NewCall } from './call-repository'
import { callFailure, disconnectedMeanwhile, noAnswer, refusedFile, serverAway, tooManyCalls } from './errors'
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
  files?: NewCall['files']
  timeoutMs: number
}

export interface Answered<Tool extends FileServerTool> {
  result: ToolResult<Tool>
  files: FileServerCallFile[]
}

export const forgetSent = ({ organizationId }: Pick<Asker, 'organizationId'>, sent: readonly Pick<FileServerCallFile, 'direction' | 'fileId'>[]): Promise<string[]> =>
  forgetBlobs(organizationId, sent.flatMap(({ direction, fileId }) => (direction === 'upload' && fileId ? [fileId] : [])))

const awaySince = ({ lastSeenAt }: FileServer): string => lastSeenAt.toISOString()

async function lastWordOf({ organizationId }: Asker, server: FileServer): Promise<FileServer> {
  return (await findServer(organizationId, server.id)) ?? server
}

/** One question to a server and its answer. When nobody waits any more, it is taken back with every file it brought. */
export async function ask<Tool extends FileServerTool>(asker: Asker, server: FileServer, question: Question<Tool>, signal?: AbortSignal): Promise<Answered<Tool>> {
  if (!isConnected(server, new Date())) throw serverAway(server.name, awaySince(server))
  const deadlineAt = new Date(Date.now() + question.timeoutMs)
  const placed = await insertCall(
    asker,
    { serverId: server.id, askedBy: asker.userId, tool: question.tool, arguments: question.arguments, files: question.files, deadlineAt },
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
  if (!taken) throw disconnectedMeanwhile()
  if (taken.content !== null && !signal?.aborted) return { result: JSON.parse(taken.content) as ToolResult<Tool>, files: taken.files }
  await forgetSent(asker, taken.files)
  const refused = taken.files.find((file) => file.refused !== null)?.refused
  if (refused) throw refusedFile(refused)
  if (taken.error) throw callFailure(taken.error)
  if (signal?.aborted) throw new ServiceUnavailableError('Nobody waited for the answer of the office’s server any more.')
  if (ended === 'away') throw serverAway(server.name, awaySince(await lastWordOf(asker, server)))
  throw noAnswer(server.name)
}
