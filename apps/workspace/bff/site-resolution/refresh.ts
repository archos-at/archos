import { bevAttribution } from './bev'
import { readBevArchive, type BevArchive } from './bev-archive'
import { importRelease, type ImportResult, type WithPlatform } from './import'
import type { AddressRegister } from './registers'

export const REFRESH_WINDOW_MONTHS = 12

const NOT_PUBLISHED: ReadonlySet<number> = new Set([403, 404, 410])
const ZIP_SIGNATURE = [0x50, 0x4b]

export type Fetch = (url: string, init?: { headers: Record<string, string> }) => Promise<Response>

export type RefreshOutcome =
  | { register: string; outcome: 'current'; activeReferenceDate: string }
  | ({ register: string; outcome: 'imported'; referenceDate: string; skipped: number } & ImportResult)

export class RegisterRefreshError extends Error {
  override name = 'RegisterRefreshError'
}

export function candidateReferenceDates(active: string | null, today: string): string[] {
  const [year, month] = today.split('-').map(Number)
  return Array.from({ length: REFRESH_WINDOW_MONTHS + 1 }, (_, back) =>
    new Date(Date.UTC(year, month - 1 - back, 1)).toISOString().slice(0, 10)
  ).filter((date) => active === null || date > active)
}

interface ActiveRelease {
  referenceDate: string
  sourceUrl: string | null
  importedAt: Date
}

function unchangedSince(response: Response, since: Date): boolean {
  const modified = Date.parse(response.headers.get('last-modified') ?? '')
  return response.status === 304 || (response.ok && modified <= since.getTime())
}

async function publishedArchive(url: string, fetchArchive: Fetch, since: Date | null = null): Promise<Uint8Array | null> {
  const response = await fetchArchive(url, since ? { headers: { 'if-modified-since': since.toUTCString() } } : undefined)
  const notPublished = NOT_PUBLISHED.has(response.status) || (response.ok && response.headers.get('content-type')?.startsWith('text/html'))
  if (notPublished || (since && unchangedSince(response, since))) {
    await response.body?.cancel()
    return null
  }
  if (!response.ok) {
    await response.body?.cancel()
    throw new RegisterRefreshError(`${url} answered ${response.status}.`)
  }
  const bytes = new Uint8Array(await response.arrayBuffer())
  if (!ZIP_SIGNATURE.every((byte, index) => bytes[index] === byte)) throw new RegisterRefreshError(`${url} is not a zip archive.`)
  return bytes
}

async function activeRelease(withPlatform: WithPlatform, register: AddressRegister): Promise<ActiveRelease | null> {
  const [active] = await withPlatform((tx) => tx<{ reference_date: string; source_url: string | null; imported_at: Date }[]>`
    SELECT reference_date::text, source_url, imported_at FROM address_register_releases
    WHERE register = ${register.id} AND status = 'active'`)
  return active ? { referenceDate: active.reference_date, sourceUrl: active.source_url, importedAt: new Date(active.imported_at) } : null
}

interface FoundRelease {
  referenceDate: string
  sourceUrl: string
  archive: BevArchive
}

async function latestRelease(register: AddressRegister, active: ActiveRelease | null, fetchArchive: Fetch): Promise<FoundRelease | null> {
  const sourceUrl = register.latestDownloadUrl
  if (!sourceUrl) return null
  const bytes = await publishedArchive(sourceUrl, fetchArchive, active?.sourceUrl === sourceUrl ? active.importedAt : null)
  if (!bytes) return null
  const archive = readBevArchive(bytes)
  const { referenceDate } = archive
  if (!referenceDate) throw new RegisterRefreshError(`${sourceUrl} names no reference date.`)
  return active && referenceDate <= active.referenceDate ? null : { referenceDate, sourceUrl, archive }
}

async function datedRelease(register: AddressRegister, candidates: readonly string[], fetchArchive: Fetch): Promise<FoundRelease | null> {
  for (const referenceDate of candidates) {
    const sourceUrl = register.downloadUrl(referenceDate)
    const bytes = await publishedArchive(sourceUrl, fetchArchive)
    if (!bytes) continue
    const archive = readBevArchive(bytes)
    if (archive.referenceDate && archive.referenceDate !== referenceDate)
      throw new RegisterRefreshError(`${sourceUrl} says it is of ${archive.referenceDate}.`)
    return { referenceDate, sourceUrl, archive }
  }
  return null
}

export async function refreshRegister(
  withPlatform: WithPlatform,
  register: AddressRegister,
  { today, fetchArchive = fetch }: { today: string; fetchArchive?: Fetch }
): Promise<RefreshOutcome> {
  const active = await activeRelease(withPlatform, register)
  const candidates = candidateReferenceDates(active?.referenceDate ?? null, today)
  const found = (await latestRelease(register, active, fetchArchive)) ?? (await datedRelease(register, candidates, fetchArchive))
  if (found) {
    const { referenceDate, sourceUrl, archive } = found
    const entries = archive.entries()
    const result = await importRelease(withPlatform, { register, referenceDate, attribution: bevAttribution(referenceDate), sourceUrl, entries })
    return { register: register.id, outcome: 'imported', referenceDate, skipped: archive.skipped(), ...result }
  }
  if (!active || candidates.length > REFRESH_WINDOW_MONTHS)
    throw new RegisterRefreshError(
      `${register.id}: no release of the last ${REFRESH_WINDOW_MONTHS} months is published where the record says; the active one is ${active?.referenceDate ?? 'none'}.`
    )
  return { register: register.id, outcome: 'current', activeReferenceDate: active.referenceDate }
}
