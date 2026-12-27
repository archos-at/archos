export const TEXT_CONTRAST = 4.5
export const GRAPHIC_CONTRAST = 3

const channels = (hex) => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16))
const toHex = (rgb) => `#${rgb.map((c) => Math.round(c).toString(16).padStart(2, '0')).join('')}`

function luminance(hex) {
  const [r, g, b] = channels(hex).map((c) => {
    const s = c / 255
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

export function contrast(a, b) {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (light + 0.05) / (dark + 0.05)
}

export const ratio = (a, b) => Math.floor(contrast(a, b) * 100) / 100

export function mix(from, to, share) {
  const [a, b] = [channels(from), channels(to)]
  return toHex(a.map((c, i) => c + (b[i] - c) * share))
}

/** The colour moved toward `ink` in steps of 1 % until it reaches `minimum` against `paper`; unchanged if it already does. */
export function lift(color, { ink, paper, minimum = GRAPHIC_CONTRAST }) {
  for (let step = 0; step <= 100; step += 1) {
    const candidate = mix(color, ink, step / 100)
    if (contrast(candidate, paper) >= minimum) return candidate
  }
  return ink
}

/** The colour as it is where it reads as text on every ground, else moved toward black, or white where black cannot, keeping its hue. */
export function readable(color, grounds) {
  const least = (candidate) => Math.min(...grounds.map((ground) => contrast(candidate, ground)))
  const toward = least('#000000') >= least('#ffffff') ? '#000000' : '#ffffff'
  for (let step = 0; step < 100; step += 1) {
    const candidate = mix(color, toward, step / 100)
    if (least(candidate) >= TEXT_CONTRAST) return candidate
  }
  return toward
}

export const lower = (hex) => hex.toLowerCase()
export const bare = (hex) => hex.slice(1).toUpperCase()
