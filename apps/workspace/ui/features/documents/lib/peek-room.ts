/** A plan check's page shows a plan beside its findings, in the same pane the chat uses. */
export const isPlanCheckPath = (pathname: string): boolean => /^\/app\/projects\/[^/]+\/checks\/[^/]+\/?$/.test(pathname)

export const peekHasRoom = (pathname: string | null | undefined, isMobile: boolean): boolean =>
  !isMobile && (Boolean(pathname?.includes('/chat')) || isPlanCheckPath(pathname ?? ''))
