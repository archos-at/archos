/** The asker's connected computer whose CAD program this page runs in, as the CAD connection last told it. */
let computer: string | null = null

export function rememberAskingComputer(deviceId: string | null): void {
  computer = typeof window !== 'undefined' && window.CadHost !== undefined ? deviceId : null
}

/** Null where the page is not inside the CAD program, or does not know which computer it is. */
export function askedOnComputer(): string | null {
  return typeof window !== 'undefined' && window.CadHost !== undefined ? computer : null
}
