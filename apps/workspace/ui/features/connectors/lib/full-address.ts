const NAMES_A_SCHEME = /^[a-z][a-z0-9+.-]*:\/\//i
const WEB_ADDRESS = /^https?:\/\/\S+$/i
const HOST_AND_PATH = /^(?:[\p{L}\p{N}-]+\.)+\p{L}[\p{L}\p{N}-]+(?::\d+)?\/\S*$/u

export function fullAddress(typed: string): string | null {
  const text = typed.trim()
  const address = NAMES_A_SCHEME.test(text) ? text : `https://${text}`
  if (text === '' || !URL.canParse(address)) return null
  return /^https?:$/.test(new URL(address).protocol) ? address : null
}

/** The address a searched text can only be, as nobody calls a service by a scheme or by a host with a path. */
export function typedAddress(text: string): string | null {
  return WEB_ADDRESS.test(text) || HOST_AND_PATH.test(text) ? fullAddress(text) : null
}
