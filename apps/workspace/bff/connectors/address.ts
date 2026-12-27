import { assertSafeBaseUrl } from '@/lib/llm-credentials/base-url'

/** An address as connectors are stored under it, so the same server is recognized again. Throws BaseUrlRefused for one we do not call. */
export function connectorAddress(given: string): string {
  assertSafeBaseUrl(given)
  const url = new URL(given)
  url.hash = ''
  return url.toString()
}
