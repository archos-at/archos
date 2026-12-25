import type { SignedInPerson, WhoIsSignedIn } from './who-is-signed-in'

let owner: SignedInPerson | null = null

export function pageOwner(): SignedInPerson | null {
  return owner
}

export function setPageOwner(identity: SignedInPerson | null): void {
  owner = identity
}

export function isSamePerson(now: WhoIsSignedIn, expected: SignedInPerson): boolean {
  return typeof now === 'object' && now.userId === expected.userId && now.organizationId === expected.organizationId
}
