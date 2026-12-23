/** The address comes from the other service, so only a web page is followed. */
export function leaveForSignIn(url: string): void {
  if (!/^https?:$/.test(new URL(url).protocol)) throw new Error('The sign-in address is not a web page')
  window.location.assign(url)
}
