import { doorOfPrincipal } from './policy'
import type { AgentPrincipal } from './principal'

export const SCRIPT_RUN = 'script-run'
export const SCRIPT_READ = 'script-read'

export function codeRunnerUrl(): string | null {
  const url = process.env.CODE_RUNNER_URL?.trim()
  return url ? url : null
}

export function offersScriptRun(principal: Pick<AgentPrincipal, 'credential' | 'door'>): boolean {
  return principal.credential !== 'turn' && doorOfPrincipal(principal) === 'office' && codeRunnerUrl() !== null
}
