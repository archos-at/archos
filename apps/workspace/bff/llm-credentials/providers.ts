import type { LookupAddress } from 'node:dns'
import { lookup } from 'node:dns/promises'
import ipaddr from 'ipaddr.js'
import { ApiError } from '@/lib/api/api-error'

export const LLM_CREDENTIAL_PROVIDERS = ['openrouter', 'openai', 'azure-openai', 'custom'] as const
export type LlmCredentialProvider = (typeof LLM_CREDENTIAL_PROVIDERS)[number]

interface ProviderPreset {
  defaultBaseUrl: string | null
  allowsCustomBaseUrl: boolean
}

const PRESETS: Record<LlmCredentialProvider, ProviderPreset> = {
  openrouter: { defaultBaseUrl: 'https://openrouter.ai/api/v1', allowsCustomBaseUrl: false },
  openai: { defaultBaseUrl: 'https://api.openai.com/v1', allowsCustomBaseUrl: false },
  'azure-openai': { defaultBaseUrl: null, allowsCustomBaseUrl: true },
  custom: { defaultBaseUrl: null, allowsCustomBaseUrl: true },
}

export function isKnownProvider(value: string): value is LlmCredentialProvider {
  return (LLM_CREDENTIAL_PROVIDERS as readonly string[]).includes(value)
}

export function resolveBaseUrl(provider: LlmCredentialProvider, baseUrl: string | null | undefined): string {
  const preset = PRESETS[provider]
  const supplied = baseUrl?.trim() || null
  if (supplied && !preset.allowsCustomBaseUrl) {
    throw new Error(`Provider "${provider}" uses its fixed endpoint; a custom base URL is not allowed`)
  }
  const effective = supplied ?? preset.defaultBaseUrl
  if (!effective) {
    throw new Error(`Provider "${provider}" requires a base URL`)
  }
  return effective.replace(/\/+$/, '')
}

const NAMES_ONLY_A_PRIVATE_NETWORK_KNOWS = ['localhost', 'local', 'localdomain', 'internal', 'svc']

export type BaseUrlRefusal = 'not-a-url' | 'not-https' | 'credentials' | 'private-address' | 'resolves-private'

const REFUSALS: Record<BaseUrlRefusal, string> = {
  'not-a-url': 'Base URL is not a valid URL',
  'not-https': 'Base URL must use HTTPS',
  credentials: 'Base URL must not embed credentials',
  'private-address': 'Base URL points at a private or local network address',
  'resolves-private': 'Base URL resolves to a private or local network address',
}

export class BaseUrlRefusedError extends ApiError {
  constructor(readonly reason: BaseUrlRefusal) {
    super(400, 'BASE_URL_REFUSED', REFUSALS[reason], { reason })
  }
}

export function isPublicAddress(address: string): boolean {
  return ipaddr.isValid(address) && ipaddr.process(address).range() === 'unicast'
}

function privateNetworksMayBeReached(): boolean {
  return (process.env.BYOK_ALLOW_PRIVATE_BASE_URLS ?? '').toLowerCase() === 'true'
}

function hostOf(url: URL): string {
  return url.hostname.replace(/^\[(.*)\]$/, '$1').replace(/\.+$/, '').toLowerCase()
}

function onlyAPrivateNetworkKnows(host: string): boolean {
  return !host.includes('.') || NAMES_ONLY_A_PRIVATE_NETWORK_KNOWS.includes(host.slice(host.lastIndexOf('.') + 1))
}

export function assertSafeBaseUrl(effectiveBaseUrl: string): void {
  let url: URL
  try {
    url = new URL(effectiveBaseUrl)
  } catch {
    throw new BaseUrlRefusedError('not-a-url')
  }
  if (url.protocol !== 'https:') {
    throw new BaseUrlRefusedError('not-https')
  }
  if (url.username || url.password) {
    throw new BaseUrlRefusedError('credentials')
  }
  if (privateNetworksMayBeReached()) return
  const host = hostOf(url)
  if (ipaddr.isValid(host) ? !isPublicAddress(host) : onlyAPrivateNetworkKnows(host)) {
    throw new BaseUrlRefusedError('private-address')
  }
}

export async function assertPublicBaseUrl(effectiveBaseUrl: string): Promise<void> {
  assertSafeBaseUrl(effectiveBaseUrl)
  if (privateNetworksMayBeReached()) return
  const host = hostOf(new URL(effectiveBaseUrl))
  if (ipaddr.isValid(host)) return
  const resolved = await lookup(host, { all: true }).catch((): LookupAddress[] => [])
  if (resolved.some(({ address }) => !isPublicAddress(address))) {
    throw new BaseUrlRefusedError('resolves-private')
  }
}
