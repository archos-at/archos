import { DOTTED_VERSION, isLaterVersion } from '@/lib/signed-release/versions'
import type { ReportedUpdate, ServerUpdate } from './wire'

/** Null where nobody can say: no release is known, or the program has not said how it stands with the one that is offered now. */
export function serverUpdate(runs: string, reported: ReportedUpdate | null, latest: string | null): ServerUpdate | null {
  if (latest === null || !DOTTED_VERSION.test(runs)) return null
  if (!isLaterVersion(latest, runs)) return { version: runs, state: 'current', problem: null, host: null }
  return reported?.version === latest ? reported : null
}
