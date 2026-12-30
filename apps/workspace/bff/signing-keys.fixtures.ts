import { expect, vi } from 'vitest'

export const FIRST_KEY = Buffer.alloc(32, 1).toString('base64')
export const SECOND_KEY = Buffer.alloc(32, 2).toString('base64')

export interface SigningDeploy {
  stage?: string
  key?: string
  accepted?: string
}

export function stubSigningDeploy({ stage = 'accept', key = '', accepted = '' }: SigningDeploy): void {
  vi.stubEnv('INTERNAL_API_TOKEN', 'a-shared-internal-token-for-the-signing-specs')
  vi.stubEnv('INTERNAL_AUTH_STAGE', stage)
  vi.stubEnv('BFF_SIGNING_KEY', key)
  vi.stubEnv('BFF_ACCEPTED_SIGNING_KEY', accepted)
}

const DEPLOYS = [
  { name: 'shared token', signer: 'token', deploy: {} },
  { name: 'accept', signer: 'token', deploy: { key: FIRST_KEY } },
  { name: 'issue', signer: 'first', deploy: { stage: 'issue', key: FIRST_KEY } },
  { name: 'only', signer: 'first', deploy: { stage: 'only', key: FIRST_KEY } },
  { name: 'second key accepted', signer: 'first', deploy: { stage: 'only', key: FIRST_KEY, accepted: SECOND_KEY } },
  { name: 'second key signs', signer: 'second', deploy: { stage: 'only', key: SECOND_KEY, accepted: FIRST_KEY } },
  { name: 'first key dropped', signer: 'second', deploy: { stage: 'only', key: SECOND_KEY } },
] as const

const OPENS: Record<(typeof DEPLOYS)[number]['name'], readonly string[]> = {
  'shared token': ['token'],
  accept: ['token', 'first'],
  issue: ['token', 'first'],
  only: ['first'],
  'second key accepted': ['first', 'second'],
  'second key signs': ['second', 'first'],
  'first key dropped': ['second'],
}

/** Signs at every deploy and opens at every deploy: neighbours read each other while pods roll, and a dropped key opens nothing. */
export async function expectKeysToRoll(
  sign: () => string | Promise<string>,
  opens: (signed: string) => boolean | Promise<boolean>,
): Promise<void> {
  for (const from of DEPLOYS) {
    stubSigningDeploy(from.deploy)
    const signed = await sign()
    for (const to of DEPLOYS) {
      stubSigningDeploy(to.deploy)
      expect(await opens(signed), `signed at "${from.name}", opened at "${to.name}"`).toBe(OPENS[to.name].includes(from.signer))
    }
  }
}
