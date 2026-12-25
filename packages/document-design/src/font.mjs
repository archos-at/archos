const SFNT = new Set([0x00010000, 0x4f54544f, 0x74727565])
const FAMILY = 1
const TYPOGRAPHIC_FAMILY = 16
const WINDOWS = 3
const MAC = 1
const ENGLISH = 0x409

const view = (bytes) => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)

function tables(data) {
  const out = new Map()
  for (let i = 0; i < data.getUint16(4); i += 1) {
    const at = 12 + i * 16
    const tag = String.fromCharCode(...[0, 1, 2, 3].map((k) => data.getUint8(at + k)))
    out.set(tag, data.getUint32(at + 8))
  }
  return out
}

function decode(data, at, length, platform) {
  let text = ''
  if (platform === WINDOWS) for (let k = 0; k < length; k += 2) text += String.fromCharCode(data.getUint16(at + k))
  else for (let k = 0; k < length; k += 1) text += String.fromCharCode(data.getUint8(at + k))
  return text
}

function names(data, offset) {
  const found = new Map()
  const strings = offset + data.getUint16(offset + 4)
  for (let i = 0; i < data.getUint16(offset + 2); i += 1) {
    const record = offset + 6 + i * 12
    const [platform, , language, id, length, at] = [0, 2, 4, 6, 8, 10].map((k) => data.getUint16(record + k))
    const rank = platform === WINDOWS ? (language === ENGLISH ? 0 : 1) : platform === MAC ? 2 : 3
    if (rank === 3 || (found.has(id) && found.get(id).rank <= rank)) continue
    found.set(id, { rank, text: decode(data, strings + at, length, platform) })
  }
  return (id) => found.get(id)?.text
}

/** The facts of a TrueType or OpenType file a design system relies on, or null if the bytes are no such file. */
export function readFont(bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.byteLength < 12) return null
  const data = view(bytes)
  if (!SFNT.has(data.getUint32(0))) return null
  try {
    const table = tables(data)
    if (!table.has('name') || !table.has('OS/2')) return null
    const name = names(data, table.get('name'))
    const os2 = table.get('OS/2')
    const panose = [...bytes.subarray(os2 + 32, os2 + 42)].map((b) => b.toString(16).padStart(2, '0')).join('').toUpperCase()
    return {
      family: name(TYPOGRAPHIC_FAMILY) ?? name(FAMILY),
      officeName: name(FAMILY),
      weight: data.getUint16(os2 + 4),
      bold: (data.getUint16(os2 + 62) & 0x20) !== 0,
      italic: (data.getUint16(os2 + 62) & 1) === 1,
      panose,
    }
  } catch {
    return null
  }
}
