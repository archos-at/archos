import type { SiteAuthority } from '@/lib/site-resolution/wire'

export interface PlatformAddressee {
  name: string
  territoryId: string
  authorityId?: string
}

export type PlatformDirectiveVerdict =
  | { verdict: 'applies'; authority: string; territoryId: string }
  | { verdict: 'excluded' }
  | { verdict: 'authority_unknown' }

export function directiveVerdict(
  addressees: readonly PlatformAddressee[],
  site: SiteAuthority | null,
  territoryId: string | null,
): PlatformDirectiveVerdict {
  if (!territoryId || !site || site.status !== 'decided') return { verdict: 'authority_unknown' }
  const named = addressees.filter((addressee) => addressee.authorityId)
  if (named.length === 0) return { verdict: 'authority_unknown' }
  for (const addressee of named) {
    const body = site.bodies.find((candidate) => candidate.authorityId === addressee.authorityId)
    if (body) return { verdict: 'applies', authority: body.name ?? addressee.name, territoryId }
  }
  return { verdict: 'excluded' }
}

const workKeyOf = (lowered: string) => lowered.replace(/\s+/g, ' ').trim().replace(/:\d{4}(-\d{2}(-\d{2})?)?$/, '')

export function designationKey(designation: string): string {
  return workKeyOf(designation.toLocaleLowerCase('de'))
}

export interface ListedEdition {
  designation: string
  title: string
  editionLabel: string
}

export interface PlatformDirective {
  title: string
  designation: string | null
  editionLabel: string | null
  authorities: string[]
  verdict: Exclude<PlatformDirectiveVerdict, { verdict: 'excluded' }>
}
