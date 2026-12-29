import PostalMime, { type Address } from 'postal-mime'
import { decodeText, decodeWindows, Locked, type Pages } from './binary.ts'
import type { CompoundFile } from './compound-file.ts'
import { rtfText } from './rtf.ts'
import { webText } from './web.ts'

interface Letter {
  from: string
  to: string
  copy: string
  date: string
  subject: string
  text: string
  files: string[]
}

const written = ({ from, to, copy, date, subject, text, files }: Letter): Pages => {
  const head = [['From', from], ['To', to], ['Cc', copy], ['Date', date], ['Subject', subject], ['Attachments', files.join(', ')]]
  return [`${head.filter(([, value]) => value).map(([name, value]) => `${name}: ${value}`).join('\n')}\n\n${text}`]
}

const people = (addresses: Address[] | undefined): string =>
  (addresses ?? []).flatMap((one) => (one.group ? one.group : [one])).map(({ name, address }) => (name && address ? `${name} <${address}>` : name || address || '')).join(', ')

export async function readMail(bytes: Buffer): Promise<Pages> {
  const mail = await PostalMime.parse(bytes)
  return written({
    from: people(mail.from ? [mail.from] : []),
    to: people(mail.to),
    copy: people(mail.cc),
    date: mail.date ?? '',
    subject: mail.subject ?? '',
    text: mail.text?.trim() ? mail.text : webText(mail.html ?? ''),
    files: mail.attachments.map(({ filename }) => filename ?? '').filter(Boolean),
  })
}

const FIELD = { subject: '0037', from: '0C1A', fromAddress: '5D01', to: '0E04', copy: '0E03', text: '1000', web: '1013', packed: '1009', long: '3707', short: '3704' } as const
const SENT = 0x0039
const DELIVERED = 0x0e06
const PROPERTIES_HEAD = 32
const FILETIME_EPOCH_MS = 11_644_473_600_000n

function sentAt(properties: Buffer | null): string {
  if (!properties) return ''
  for (const wanted of [SENT, DELIVERED]) {
    for (let at = PROPERTIES_HEAD; at + 16 <= properties.length; at += 16) {
      if (properties.readUInt16LE(at + 2) === wanted) return new Date(Number(properties.readBigUInt64LE(at + 8) / 10_000n - FILETIME_EPOCH_MS)).toISOString()
    }
  }
  return ''
}

const DICTIONARY = '{\\rtf1\\ansi\\mac\\deff0\\deftab720{\\fonttbl;}{\\f0\\fnil \\froman \\fswiss \\fmodern \\fscript \\fdecor MS Sans SerifSymbolArialTimes New RomanCourier{\\colortbl\\red0\\green0\\blue0\r\n\\par \\pard\\plain\\f0\\fs20\\b\\i\\u\\tab\\tx'
const WINDOW = 4096

/** Outlook packs RTF with a scheme of its own (MS-OXRTFCP). */
export function unpackRtf(packed: Buffer): Buffer {
  if (packed.length < 16 || packed.readUInt32LE(8) !== 0x75465a4c) return packed.subarray(16)
  const window = Buffer.alloc(WINDOW)
  window.write(DICTIONARY, 'latin1')
  let write = DICTIONARY.length
  const out: number[] = []
  const add = (byte: number): void => {
    out.push(byte)
    window[write] = byte
    write = (write + 1) % WINDOW
  }
  for (let at = 16; at < packed.length; ) {
    const control = packed[at++] as number
    for (let bit = 0; bit < 8 && at < packed.length; bit += 1) {
      if (!((control >> bit) & 1)) {
        add(packed[at++] as number)
        continue
      }
      if (at + 2 > packed.length) return Buffer.from(out)
      const reference = packed.readUInt16BE(at)
      at += 2
      const offset = reference >> 4
      if (offset === write) return Buffer.from(out)
      for (let index = 0; index < (reference & 15) + 2; index += 1) add(window[(offset + index) % WINDOW] as number)
    }
  }
  return Buffer.from(out)
}

export function readOutlook(file: CompoundFile): Pages {
  const field = (id: string, storage = ''): string => {
    const wide = file.stream(`${storage}__substg1.0_${id}001F`)
    const narrow = wide ? null : file.stream(`${storage}__substg1.0_${id}001E`)
    return (wide ? wide.toString('utf16le') : narrow ? decodeWindows(narrow) : '').replace(/\0+$/, '')
  }
  const web = file.stream(`__substg1.0_${FIELD.web}0102`)
  const packed = file.stream(`__substg1.0_${FIELD.packed}0102`)
  const attachments = new Set(file.names().flatMap((name) => /^(__attach_version1\.0_#[0-9A-F]+\/)/i.exec(name)?.[1] ?? []))
  if (/^IPM\.Note\.(?:rpmsg|SMIME)$/i.test(field('001A'))) throw new Locked()
  const from = [field(FIELD.from), field(FIELD.fromAddress)].filter(Boolean)
  return written({
    from: from.length === 2 ? `${from[0]} <${from[1]}>` : (from[0] ?? ''),
    to: field(FIELD.to),
    copy: field(FIELD.copy),
    date: sentAt(file.stream('__properties_version1.0')),
    subject: field(FIELD.subject),
    text: field(FIELD.text) || (web ? webText(decodeText(web)) : packed ? rtfText(unpackRtf(packed).toString('latin1')) : ''),
    files: [...attachments].map((storage) => field(FIELD.long, storage) || field(FIELD.short, storage)).filter(Boolean),
  })
}
