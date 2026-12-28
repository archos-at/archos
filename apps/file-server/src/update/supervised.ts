export type ToSupervisor = 'reported-in' | 'restart'
export type FromSupervisor = 'stop'
export const SUPERVISED = 'FILE_SERVER_SUPERVISED'

/** Read once and taken away, so that nothing this program starts carries it on. */
export const startedBySupervisor = process.env[SUPERVISED] !== undefined
delete process.env[SUPERVISED]
let told = false

export const isSupervised = (): boolean => startedBySupervisor && process.connected === true

const tell = (message: ToSupervisor): void => {
  if (isSupervised()) process.send?.(message, () => {})
}

/** The workspace has answered this program: a new version stays. Cheap to call with every answer. */
export function reportIn(): void {
  if (told) return
  told = true
  tell('reported-in')
}

export const askForRestart = (): void => tell('restart')

const LONGEST_GOODBYE_MS = 15_000

/** Stops with the supervisor: asked to, as on SIGTERM (which Windows does not have), or because it is gone. */
export function followSupervisor(): void {
  if (!isSupervised()) return
  const end = () => {
    setTimeout(() => process.exit(1), LONGEST_GOODBYE_MS).unref()
    if (process.listenerCount('SIGTERM') > 0) process.emit('SIGTERM', 'SIGTERM')
    else process.exit(0)
  }
  process.on('message', (message) => {
    if (message === 'stop') end()
  })
  process.once('disconnect', end)
  process.channel?.unref()
}
