import { DOTTED_VERSION, isLaterVersion } from '@/lib/signed-release/versions'
import type { ProgramUpdate, ReportedUpdate, ServerUpdate } from './wire'

/** Null where nobody can say: no release is known, or the program has not said how it stands with the one that is offered now. */
export function serverUpdate(runs: string, reported: ReportedUpdate | null, latest: string | null): ServerUpdate | null {
  if (latest === null || !DOTTED_VERSION.test(runs)) return null
  if (!isLaterVersion(latest, runs)) return { version: runs, state: 'current', problem: null, host: null }
  return reported?.version === latest ? reported : null
}

/** A program that cannot say how it stands is from before the first release and trusts none of them: somebody has to fetch the new one. */
export const saidOrByHand = (said: ReportedUpdate | null | undefined, offered: Pick<ProgramUpdate, 'version'> | null): ReportedUpdate | null =>
  said === undefined && offered ? { version: offered.version, state: 'by_hand', problem: null, host: null } : (said ?? null)
