import 'server-only'
import { forgetBlobs } from '@/lib/files/blobs'
import { forgetCallsWithFiles, ownersWithAbandonedCalls, releaseAbandoned, type Released } from './call-repository'
import { tellPerson, type CadOwner } from './live'

const OWNERS_PER_SWEEP = 200

export async function finishRelease(owner: CadOwner, { changes, files }: Released): Promise<void> {
  const kept = new Set(await forgetBlobs(owner.organizationId, files.map((file) => file.fileId)))
  await forgetCallsWithFiles(owner, files.flatMap((file) => (kept.has(file.fileId) ? [] : [file.callId])))
  for (const change of changes) await tellPerson(owner, { kind: 'cad.change', ...change })
}

export const releaseCalls = async (owner: CadOwner, now: Date): Promise<void> => finishRelease(owner, await releaseAbandoned(owner, now))

export async function sweepCadCalls(now: Date = new Date()): Promise<void> {
  const failed: unknown[] = []
  for (const owner of await ownersWithAbandonedCalls(now, OWNERS_PER_SWEEP)) {
    await releaseCalls(owner, now).catch((error: unknown) => failed.push(error))
  }
  if (failed.length > 0) throw failed[0]
}
