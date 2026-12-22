import { strFromU8, strToU8, zipSync } from 'fflate'

export function zipOfRawNames(entries: ReadonlyArray<readonly [Uint8Array, string]>): Uint8Array {
  const standIns = entries.map(([raw], index) => String.fromCharCode(65 + index).repeat(raw.length))
  const packed = zipSync(Object.fromEntries(entries.map(([, content], index) => [standIns[index], strToU8(content)])))
  const byteByByte = strFromU8(packed, true)
  entries.forEach(([raw], index) => {
    for (let at = byteByByte.indexOf(standIns[index]); at >= 0; at = byteByByte.indexOf(standIns[index], at + 1)) packed.set(raw, at)
  })
  return packed
}

export const packedByAMac = (entries: Readonly<Record<string, string>>): Uint8Array =>
  zipOfRawNames(Object.entries(entries).map(([name, content]) => [strToU8(name.normalize('NFD')), content]))
