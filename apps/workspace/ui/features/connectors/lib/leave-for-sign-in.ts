const STILL_HERE_MS = 15_000

/** The address comes from the other service, so only a web page is followed. Settles once the person is still here after a while, or back again. */
export async function leaveForSignIn(url: string): Promise<void> {
  if (!/^https?:$/.test(new URL(url).protocol)) throw new Error('The sign-in address is not a web page')
  window.location.assign(url)
  await new Promise<void>((settle) => {
    window.addEventListener('pageshow', () => settle(), { once: true })
    window.setTimeout(settle, STILL_HERE_MS)
  })
}
