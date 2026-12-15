export function getBackendUrl(): string {
  const url = process.env.BACKEND_URL || process.env.NEXT_PUBLIC_BACKEND_URL || 'http://localhost:8000'
  return url.replace(/\/$/, '')
}

/** The chat tier, which alone reaches the code runner; null where none is configured. */
export function getChatBackendUrl(): string | null {
  const url = (process.env.BACKEND_CHAT_URL ?? '').trim()
  return url ? url.replace(/\/$/, '') : null
}
