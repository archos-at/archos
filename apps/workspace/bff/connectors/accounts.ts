import 'server-only'
import { and, eq, gt, isNull, lt, or, sql, type SQL } from 'drizzle-orm'
import { getDb } from '@/lib/db'
import { connectorAccounts, type ConnectorAccountRow } from '@/lib/db/schema/connectors'
import { accountOf, type Person } from './repository'
import { settingsAfterRefresh } from './tool-settings'
import type { ConnectorTool, ToolSettings } from './vocabulary'

type AccountPatch = Partial<Omit<ConnectorAccountRow, 'connectorId' | 'userId' | 'organizationId' | 'createdAt' | 'updatedAt'>>

export async function saveAccount(person: Person, connectorId: string, patch: AccountPatch): Promise<void> {
  await getDb()
    .insert(connectorAccounts)
    .values({ connectorId, userId: person.userId, organizationId: person.organizationId, ...patch })
    .onConflictDoUpdate({
      target: [connectorAccounts.connectorId, connectorAccounts.userId],
      set: { ...patch, updatedAt: new Date() },
      setWhere: accountOf(person),
    })
}

const accountAt = (person: Person, connectorId: string) => and(accountOf(person), eq(connectorAccounts.connectorId, connectorId))

/** False when the account is no longer as `asLongAs` says, so work that took a while never overwrites what the person did meanwhile. */
async function changeAccount(person: Person, connectorId: string, patch: AccountPatch, asLongAs?: SQL): Promise<boolean> {
  const changed = await getDb()
    .update(connectorAccounts)
    .set({ ...patch, updatedAt: new Date() })
    .where(and(accountAt(person, connectorId), asLongAs))
    .returning({ connectorId: connectorAccounts.connectorId })
  return changed.length > 0
}

export const saveSignIn = (person: Person, connectorId: string, stateHash: string, sealedSignIn: string): Promise<boolean> =>
  changeAccount(person, connectorId, { status: 'signed_in', sealedSignIn }, eq(connectorAccounts.pendingStateHash, stateHash))

export const replaceSignIn = (person: Person, connectorId: string, held: string, renewed: string): Promise<boolean> =>
  changeAccount(person, connectorId, { sealedSignIn: renewed, renewingUntil: null }, eq(connectorAccounts.sealedSignIn, held))

export const releaseRenewal = (person: Person, connectorId: string): Promise<boolean> =>
  changeAccount(person, connectorId, { renewingUntil: null })

export const markExpired = (person: Person, connectorId: string): Promise<boolean> =>
  changeAccount(person, connectorId, { status: 'expired' }, eq(connectorAccounts.status, 'signed_in'))

export const forgetPending = (person: Person, connectorId: string, stateHash: string): Promise<boolean> =>
  changeAccount(person, connectorId, { pendingStateHash: null, pendingUntil: null }, eq(connectorAccounts.pendingStateHash, stateHash))

const SIGNED_OUT = {
  status: 'signed_out',
  sealedSignIn: null,
  renewingUntil: null,
  sealedPending: null,
  pendingStateHash: null,
  pendingUntil: null,
} as const satisfies AccountPatch

export async function takeSignIn(person: Person, connectorId: string): Promise<string | null> {
  return getDb().transaction(async (tx) => {
    const [held] = await tx
      .select({ sealedSignIn: connectorAccounts.sealedSignIn })
      .from(connectorAccounts)
      .where(accountAt(person, connectorId))
      .for('update')
    if (!held) return null
    await tx.update(connectorAccounts).set({ ...SIGNED_OUT, updatedAt: new Date() }).where(accountAt(person, connectorId))
    return held.sealedSignIn
  })
}

export async function mergeSettings(person: Person, connectorId: string, settings: ToolSettings): Promise<void> {
  await getDb()
    .update(connectorAccounts)
    .set({ settings: sql`${connectorAccounts.settings} || ${JSON.stringify(settings)}::jsonb`, updatedAt: new Date() })
    .where(accountAt(person, connectorId))
}

export async function saveTools(
  person: Person,
  connectorId: string,
  { tools, instructions }: { tools: ConnectorTool[]; instructions: string | null },
): Promise<void> {
  await getDb().transaction(async (tx) => {
    const [account] = await tx
      .select({ status: connectorAccounts.status, tools: connectorAccounts.tools, settings: connectorAccounts.settings })
      .from(connectorAccounts)
      .where(accountAt(person, connectorId))
      .for('update')
    if (account?.status !== 'signed_in') return
    const settings = settingsAfterRefresh(account.settings, account.tools, tools)
    await tx
      .update(connectorAccounts)
      .set({ tools, instructions, settings, toolsReadAt: new Date(), updatedAt: new Date() })
      .where(accountAt(person, connectorId))
  })
}

const TOOLS_TRY_AGAIN_MINUTES = 10

export const claimToolReading = (person: Person, connectorId: string): Promise<boolean> =>
  changeAccount(
    person,
    connectorId,
    { toolsTriedAt: new Date() },
    or(
      isNull(connectorAccounts.toolsTriedAt),
      lt(connectorAccounts.toolsTriedAt, sql`now() - make_interval(mins => ${TOOLS_TRY_AGAIN_MINUTES})`),
    ),
  )

const pendingAt = (person: Person, stateHash: string) =>
  and(accountOf(person), eq(connectorAccounts.pendingStateHash, stateHash), gt(connectorAccounts.pendingUntil, sql`now()`))

export async function findPending(person: Person, stateHash: string): Promise<string | null> {
  const [pending] = await getDb()
    .select({ connectorId: connectorAccounts.connectorId })
    .from(connectorAccounts)
    .where(pendingAt(person, stateHash))
  return pending?.connectorId ?? null
}

/** Hands a started sign-in out once, and only to the person who started it. Null in place of it says that it was handed out before. */
export async function takePending(person: Person, stateHash: string): Promise<{ connectorId: string; sealedPending: string | null } | null> {
  const pending = getDb()
    .$with('pending')
    .as(
      getDb()
        .select({ connectorId: connectorAccounts.connectorId, sealedPending: connectorAccounts.sealedPending })
        .from(connectorAccounts)
        .where(pendingAt(person, stateHash))
        .for('update'),
    )
  const [taken] = await getDb()
    .with(pending)
    .update(connectorAccounts)
    .set({ sealedPending: null, updatedAt: new Date() })
    .from(pending)
    .where(and(accountOf(person), eq(connectorAccounts.connectorId, pending.connectorId)))
    .returning({ connectorId: pending.connectorId, sealedPending: pending.sealedPending })
  return taken ?? null
}

const RENEWAL_CLAIM_SECONDS = 30

/** True for the one caller who may renew now. A service that hands out each renewal token once ends the sign-in when two use it. */
export async function claimRenewal(person: Person, connectorId: string): Promise<boolean> {
  const claimed = await getDb()
    .update(connectorAccounts)
    .set({ renewingUntil: sql`now() + make_interval(secs => ${RENEWAL_CLAIM_SECONDS})` })
    .where(
      and(
        accountAt(person, connectorId),
        or(isNull(connectorAccounts.renewingUntil), lt(connectorAccounts.renewingUntil, sql`now()`)),
      ),
    )
    .returning({ connectorId: connectorAccounts.connectorId })
  return claimed.length > 0
}
