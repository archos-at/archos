import { selectorTokens, type MintedToken } from '@/lib/selector-token/token'

export { selectorOf } from '@/lib/selector-token/token'

const links = selectorTokens('guest-link:v1:')

export type MintedLinkToken = MintedToken
export const hashLinkToken = links.hash
export const mintLinkToken = links.mint
export const tokenMatches = links.matches
