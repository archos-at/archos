import { bevAttribution } from './bev'
import { readBevArchive } from './bev-archive'
import { importRelease, type ImportResult, type WithPlatform } from './import'
import type { AddressRegister } from './registers'

export const REFRESH_WINDOW_MONTHS = 12

const NOT_PUBLISHED: ReadonlySet<number> = new Set([403, 404, 410])
const ZIP_SIGNATURE = [0x50, 0x4b]

export type Fetch = (url: string) => Promise<Response>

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

async function publishedArchive(url: string, fetchArchive: Fetch): Promise<Uint8Array | null> {
  const response = await fetchArchive(url)
  if (!response.ok) {
    await response.body?.cancel()
    if (NOT_PUBLISHED.has(response.status)) return null
    throw new RegisterRefreshError(`${url} answered ${response.status}.`)
  }
  if (response.headers.get('content-type')?.startsWith('text/html')) {
    await response.body?.cancel()
    return null
  }
  const bytes = new Uint8Array(await response.arrayBuffer())
  if (!ZIP_SIGNATURE.every((byte, index) => bytes[index] === byte)) throw new RegisterRefreshError(`${url} is not a zip archive.`)
  return bytes
}

async function activeReferenceDate(withPlatform: WithPlatform, register: AddressRegister): Promise<string | null> {
  const [active] = await withPlatform((tx) => tx<{ reference_date: string }[]>`
    SELECT reference_date::text FROM address_register_releases WHERE register = ${register.id} AND status = 'active'`)
  return active?.reference_date ?? null
}

export async function refreshRegister(
  withPlatform: WithPlatform,
  register: AddressRegister,
  { today, fetchArchive = fetch }: { today: string; fetchArchive?: Fetch }
): Promise<RefreshOutcome> {
  const active = await activeReferenceDate(withPlatform, register)
  const candidates = candidateReferenceDates(active, today)
  for (const referenceDate of candidates) {
    const sourceUrl = register.downloadUrl(referenceDate)
    const bytes = await publishedArchive(sourceUrl, fetchArchive)
    if (!bytes) continue
    const archive = readBevArchive(bytes)
    if (archive.referenceDate && archive.referenceDate !== referenceDate)
      throw new RegisterRefreshError(`${sourceUrl} says it is of ${archive.referenceDate}.`)
    const result = await importRelease(withPlatform, {
      register,
      referenceDate,
      attribution: bevAttribution(referenceDate),
      sourceUrl,
      entries: archive.entries(),
    })
    return { register: register.id, outcome: 'imported', referenceDate, skipped: archive.skipped(), ...result }
  }
  if (active === null || candidates.length > REFRESH_WINDOW_MONTHS)
    throw new RegisterRefreshError(
      `${register.id}: no release of the last ${REFRESH_WINDOW_MONTHS} months is published where the record says; the active one is ${active ?? 'none'}.`
    )
  return { register: register.id, outcome: 'current', activeReferenceDate: active }
}
