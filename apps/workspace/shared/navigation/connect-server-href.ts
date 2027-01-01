export const CONNECT_SERVER_PATH = '/connect-server'

/** Behind the `#`, a browser sends the code to no server. */
export const codeFragment = (code: string): string => `#${new URLSearchParams({ code })}`

export const connectServerHref = (origin: string, code: string): string => `${origin}${CONNECT_SERVER_PATH}${codeFragment(code)}`

export const codeInFragment = (fragment: string): string | null => new URLSearchParams(fragment.replace(/^#/, '')).get('code')
