const TOLD = 'cad-copying-told'

const isModelIds = (value: unknown): value is string[] => Array.isArray(value) && value.every((one) => typeof one === 'string')

/** The models this browser profile has been told are copied from here; empty where nothing can be remembered. */
export function toldOfCopying(): ReadonlySet<string> {
  try {
    const held: unknown = JSON.parse(window.localStorage.getItem(TOLD) ?? '[]')
    return new Set(isModelIds(held) ? held : [])
  } catch {
    return new Set()
  }
}

export function rememberToldOfCopying(modelId: string): ReadonlySet<string> {
  const told = new Set(toldOfCopying()).add(modelId)
  try {
    window.localStorage.setItem(TOLD, JSON.stringify([...told]))
  } catch {
    return told
  }
  return told
}
