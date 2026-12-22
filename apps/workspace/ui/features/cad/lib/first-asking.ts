const ASKED = 'cad-connection-asked'

/** True once per browser profile, and never where nothing can be remembered: it would ask at every start. */
export function isFirstAsking(): boolean {
  try {
    if (window.localStorage.getItem(ASKED) !== null) return false
    window.localStorage.setItem(ASKED, '1')
    return true
  } catch {
    return false
  }
}
