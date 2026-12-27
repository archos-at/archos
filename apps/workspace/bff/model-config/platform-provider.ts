/** Whether a base URL reaches the platform's model provider, whose catalogue validates and names the models. */
export function targetsPlatformProvider(baseUrl: string | null | undefined): boolean {
  if (!baseUrl) return false
  try {
    const hostname = new URL(baseUrl).hostname.toLowerCase()
    return hostname === 'openrouter.ai' || hostname.endsWith('.openrouter.ai')
  } catch {
    return false
  }
}
