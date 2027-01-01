import 'server-only'
import { ApiError, BadRequestError, ConflictError, ForbiddenError, InsufficientStorageError, NotFoundError, ServiceUnavailableError, UnprocessableError, formatMegabytes } from '@/lib/api/errors'
import { FEATURE_FLAGS } from '@/lib/authz/feature-flags'
import type { FileServerCall } from '@/lib/db/schema/file-servers'
import { STORAGE_QUOTA_EXCEEDED_MESSAGE } from '@/lib/storage/service'
import { HOLDS_PROJECTS, type CallError, type FileServerTool, type HeldProjects } from './wire'

const OFFICE_ADMIN = 'an administrator of the office'
const quoted = (names: readonly string[]): string => names.map((name) => `“${name}”`).join(', ')

/** The program ends its connection on this code alone. */
export const notConnected = (): ApiError => new ApiError(401, 'FILE_SERVER_NOT_CONNECTED', 'This server is not connected. Connect it again with a new code.')

export const notSwitchedOn = (): ApiError =>
  new ForbiddenError('The office’s file server is not switched on for this organization. Use the files that are in the project.', {
    reason: 'feature-disabled',
    feature: FEATURE_FLAGS.fileServer,
  })

export const onlyAdministrators = (): ApiError => new ForbiddenError(`Only ${OFFICE_ADMIN} connects a file server and links its folders to projects.`)

const LINKS_IT = 'the person you act for is an administrator of the office and can link one in the project’s files'
const ASKS_FOR_IT = `${OFFICE_ADMIN} links one in the project’s files, and you can ask for it with assignment-change \`act: ask-server-folder\` when the person wants that`

export const nothingLinked = (mayLink: boolean): ApiError =>
  new NotFoundError(`No folder of the office’s server is linked to this project. Say so: ${mayLink ? LINKS_IT : ASKS_FOR_IT}. Until then only the files already in the project can be used.`, {
    reason: 'no_linked_folder',
  })

export const unknownPlace = (path: string, names: readonly string[]): ApiError =>
  new NotFoundError(`“${path}” is in none of the folders linked to this project. Linked are ${quoted(names)}; every path begins with /server/ and one of these names.`, {
    reason: 'unknown_path',
    linked: names,
  })

export const onlyAFile = (path: string): ApiError =>
  new UnprocessableError(`“${path}” is a folder. Name one file in it, as files-browse \`list\` or \`glob\` writes its path.`, { reason: 'not_a_file' })

/** Why it was refused, in one word. */
export function reasonOf(error: unknown): string {
  if (!(error instanceof ApiError)) return 'internal'
  const { reason } = (error.details ?? {}) as { reason?: unknown }
  return typeof reason === 'string' ? reason : error.code
}

const since = (moment: string | null): string => (moment === null ? '' : ` since ${moment.slice(0, 16).replace('T', ' ')} UTC`)

export const serverAway = (serverName: string, awaySince: string | null): ApiError =>
  new ServiceUnavailableError(
    `The office’s server ${serverName} has not been reachable${since(awaySince)}. Say so and go on with the files that are in the project; it can be asked again once it is switched on and online.`,
    { reason: 'server_away', server: serverName, since: awaySince }
  )

export const shareAway = (serverName: string, folder: string): ApiError =>
  new ServiceUnavailableError(`The server ${serverName} answers, but the drive that holds “${folder}” is away. Say so and ask again later; somebody at the office has to look at that drive.`, {
    reason: 'folder_unreachable',
    folder,
  })

export const notSharedAnyMore = (serverName: string, folder: string): ApiError =>
  new NotFoundError(`The office no longer shares “${folder}” on ${serverName}. Say so: whoever looks after the server can share it again, or ${OFFICE_ADMIN} unlinks it from this project.`, {
    reason: 'folder_not_shared',
    folder,
  })

export const folderGone = (serverName: string, folder: string): ApiError =>
  new NotFoundError(`The linked folder “${folder}” is not to be found on ${serverName}: it was renamed, moved or deleted, or the office hides it there. Say so: ${OFFICE_ADMIN} links the right folder again.`, {
    reason: 'folder_gone',
    folder,
  })

export const holdsProjects = (folder: string, held: HeldProjects): ApiError =>
  new ConflictError(
    `“${folder}” is not the folder of one project: ${held.folders} folders lie in it, such as ${quoted(held.names)}. Linked, everybody who may open this project could read all of them. Nothing was linked. ` +
      'Link the project’s own folder in it instead: folder-list `view: server-choices` with this `path` lists them. Only when the person knows this and still wants all of it opened, send it again with `confirmed: true`.',
    { reason: HOLDS_PROJECTS, folder, ...held }
  )

export const disconnectedMeanwhile = (): ApiError =>
  new ConflictError('The office’s server was disconnected while it was asked. Nothing was changed.', { reason: 'disconnected' })

export const noAnswer = (serverName: string): ApiError =>
  new ServiceUnavailableError(`The office’s server ${serverName} did not answer in time. Ask for less at once (a folder further down, fewer files) or ask again.`, { reason: 'timeout' })

const SAVE_UNSETTLED = 'The connection to the office’s server was lost while it saved the file, so nobody knows whether it is there. `list` the folder before you save it again.'

export const saveUnsettled = (): ApiError => new ServiceUnavailableError(SAVE_UNSETTLED, { reason: 'save_unsettled' })

/** Why a call the server was given ended without an answer. */
export const lostCall = (tool: FileServerTool): CallError => ({
  code: 'internal',
  message: tool === 'save' ? SAVE_UNSETTLED : 'The connection to the office’s server was lost twice while it worked on this. Ask again in a few minutes.',
})

export const tooManyCalls = (): ApiError =>
  new ConflictError('The office’s server is still working on earlier questions. Ask again in a moment, and fewer at once.', { reason: 'busy' })

export function callFailure({ code, message }: CallError): ApiError {
  const details = { reason: code }
  switch (code) {
    case 'not_found':
      return new NotFoundError(message, details)
    case 'refused':
      return new ForbiddenError(message, details)
    case 'invalid':
      return new UnprocessableError(message, details)
    case 'exists':
      return new ConflictError(message, details)
    case 'unreachable':
    case 'timeout':
    case 'internal':
      return new ServiceUnavailableError(message, details)
  }
}

export const badQuestion = (message: string): ApiError => new BadRequestError(message, { reason: 'invalid' })

export const savesNothing = (serverName: string, folder: string): ApiError =>
  new ForbiddenError(`The office does not allow new files in “${folder}” on ${serverName}. Whoever set the server up can allow it there. Nothing was saved.`, { reason: 'saving_not_allowed', folder })

export const tooLarge = (maxBytes?: number): ApiError =>
  new ApiError(413, 'FILE_TOO_LARGE', maxBytes === undefined ? 'The file is larger than the workspace takes.' : `The file is larger than the ${formatMegabytes(maxBytes)} MB the workspace takes.`, { reason: 'too_large', maxBytes })

export const refusedFile = (refused: NonNullable<FileServerCall['fileRefused']>, maxBytes?: number): ApiError =>
  refused === 'quota' ? new InsufficientStorageError(STORAGE_QUOTA_EXCEEDED_MESSAGE) : tooLarge(maxBytes)

const UNSENT: Readonly<Record<string, string>> = {
  not_found: 'is not on the server. It may have been renamed or moved: `list` or `glob` its folder again.',
  refused: 'lies outside the linked folder.',
  unreadable: 'could not be opened on the server. It may be damaged, or the program there may not read it.',
  empty: 'is empty on the server (0 bytes), so there is nothing to open or keep.',
  changed: 'was being changed while it was read. Try again in a moment.',
}

export function notSent(path: string, problem: string, maxBytes: number): ApiError {
  if (problem === 'too_large') return tooLarge(maxBytes)
  const message = `“${path}” ${UNSENT[problem] ?? `could not be fetched (${problem}).`}`
  if (problem === 'not_found') return new NotFoundError(message, { reason: problem })
  return new UnprocessableError(message, { reason: problem })
}

export const damagedOnTheWay = (path: string): ApiError => new ServiceUnavailableError(`“${path}” did not arrive as it left the server. Try again.`, { reason: 'damaged' })
