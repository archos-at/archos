// oxlint-disable-next-line grid/no-restricted-syntax -- the one place a zip is unpacked
import { unzipSync, type UnzipFileInfo } from 'fflate'

export interface ZipMember {
  name: string
  bytes: Uint8Array
}

const END_OF_CENTRAL_DIRECTORY = 0x06054b50
const ZIP64_END_LOCATOR = 0x07064b50
const ZIP64_END_OF_CENTRAL_DIRECTORY = 0x06064b50
const CENTRAL_DIRECTORY_ENTRY = 0x02014b50
const NAME_IS_UTF8 = 0x0800
const END_RECORD_FARTHEST_FROM_END = 22 + 0xffff

const CODE_PAGE_850_FROM_0X80 = Array.from(
  'ÇüéâäàåçêëèïîìÄÅÉæÆôöòûùÿÖÜø£Ø×ƒáíóúñÑªº¿®¬½¼¡«»░▒▓│┤ÁÂÀ©╣║╗╝¢¥┐└┴┬├─┼ãÃ╚╔╩╦╠═╬¤ðÐÊËÈıÍÎÏ┘┌█▄¦Ì▀ÓßÔÒõÕµþÞÚÛÙýÝ¯´­±‗¾¶§÷¸°¨·¹³²■ '
)

const strictUtf8 = new TextDecoder('utf-8', { fatal: true })
const utf8 = new TextDecoder('utf-8')

const fromCodePage850 = (raw: Uint8Array): string =>
  Array.from(raw, (byte) => (byte < 0x80 ? String.fromCharCode(byte) : CODE_PAGE_850_FROM_0X80[byte - 0x80])).join('')

function nameOf(raw: Uint8Array, markedUtf8: boolean): string {
  if (markedUtf8) return utf8.decode(raw).normalize('NFC')
  try {
    return strictUtf8.decode(raw).normalize('NFC')
  } catch {
    return fromCodePage850(raw)
  }
}

function centralDirectoryNames(zip: Uint8Array): string[] | null {
  const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength)
  const u16 = (at: number) => view.getUint16(at, true)
  const u32 = (at: number) => view.getUint32(at, true)
  const u64 = (at: number) => Number(view.getBigUint64(at, true))
  try {
    let end = zip.length - 22
    while (u32(end) !== END_OF_CENTRAL_DIRECTORY) {
      end -= 1
      if (end < 0 || zip.length - end > END_RECORD_FARTHEST_FROM_END) return null
    }
    let count = u16(end + 8)
    let at = u32(end + 16)
    if (end >= 20 && u32(end - 20) === ZIP64_END_LOCATOR) {
      const zip64End = u64(end - 12)
      if (u32(zip64End) === ZIP64_END_OF_CENTRAL_DIRECTORY) {
        count = u64(zip64End + 32)
        at = u64(zip64End + 48)
      }
    }
    const names: string[] = []
    for (let entry = 0; entry < count; entry += 1) {
      if (u32(at) !== CENTRAL_DIRECTORY_ENTRY) return null
      const nameLength = u16(at + 28)
      names.push(nameOf(zip.subarray(at + 46, at + 46 + nameLength), (u16(at + 8) & NAME_IS_UTF8) !== 0))
      at += 46 + nameLength + u16(at + 30) + u16(at + 32)
    }
    return names
  } catch {
    return null
  }
}

export function unzipNamed(zip: Uint8Array, admit: (info: UnzipFileInfo) => boolean): ZipMember[] {
  const names = centralDirectoryNames(zip)
  const nameOfKey = new Map<string, string>()
  let entry = 0
  const unpacked = unzipSync(zip, {
    filter: (info) => {
      const name = names?.[entry] ?? info.name
      entry += 1
      nameOfKey.set(info.name, name)
      return admit({ ...info, name })
    },
  })
  return Object.entries(unpacked).map(([key, bytes]) => ({ name: nameOfKey.get(key) ?? key, bytes }))
}
