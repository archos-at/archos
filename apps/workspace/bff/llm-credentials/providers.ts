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
