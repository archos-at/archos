const SHUTDOWN_HOOKS_KEY = '__appShutdownHooks'

/** `server.js` runs these before the process exits, for two seconds at most. */
export function registerShutdownHook(hook: () => Promise<void>): void {
  const holder = globalThis as Record<string, unknown>
  const hooks = (holder[SHUTDOWN_HOOKS_KEY] ??= []) as (() => Promise<void>)[]
  hooks.push(hook)
}
