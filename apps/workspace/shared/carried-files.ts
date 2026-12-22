let carried: readonly File[] = []

/** Keeps files picked on another page until the chat that page opens has started. */
export function carryFilesToChat(files: readonly File[]): void {
  carried = files
}

export function takeCarriedFiles(): readonly File[] {
  const files = carried
  carried = []
  return files
}
