export interface CarriedToChat {
  readonly files: readonly File[]
  /** Sent as the person's message once the files have arrived. */
  readonly message?: string
}

const NOTHING: CarriedToChat = { files: [] }
let carried = NOTHING

/** Keeps what was chosen on another page until the chat that page opens has started. Never from a link, so no link can make the agent act. */
export function carryToChat(chosen: CarriedToChat): void {
  carried = chosen
}

export function takeCarried(): CarriedToChat {
  const chosen = carried
  carried = NOTHING
  return chosen
}
