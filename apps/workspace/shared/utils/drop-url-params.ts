import { settleAddress } from './settle-address'

export function dropUrlParams(...names: readonly string[]): void {
  settleAddress(() => {
    const url = new URL(window.location.href)
    for (const name of names) url.searchParams.delete(name)
    window.history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`)
  })
}
