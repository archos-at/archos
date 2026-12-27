export interface Colour {
  red: number
  green: number
  blue: number
  alpha: number
}

const INK: Colour = { red: 0x1e / 255, green: 0x1e / 255, blue: 0x1e / 255, alpha: 1 }
const HEX = /^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i

/** Reads a hex colour; Excalidraw's own ink for anything else a person may have typed. */
export function colourOf(value: string): Colour {
  if (!HEX.test(value)) return INK
  const digits = value.slice(1)
  const pairs = digits.length < 6 ? [...digits].map((digit) => digit + digit) : (digits.match(/../g) as string[])
  const [red, green, blue, alpha = 1] = pairs.map((pair) => Number.parseInt(pair, 16) / 255)
  return { red, green, blue, alpha }
}

export const isClear = (value: string): boolean => value === 'transparent' || value === 'none' || value === '' || colourOf(value).alpha === 0
