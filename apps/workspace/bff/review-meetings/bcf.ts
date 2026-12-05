import 'server-only'
import { createHash } from 'node:crypto'
import { createZip, type ZipEntry } from '@/lib/bim/zip'
import { fileSlug } from '@/lib/text/latinize'
import type { MinutesContent, MinutesItem } from './wire'

const NAMESPACE = 'c1f4a7e2-3b58-4d6c-9e0a-5f2b8d1c7a46'

const TOPIC_TYPE: Record<MinutesItem['kind'], string> = {
  correction: 'Correction',
  question: 'Question',
  note: 'Note',
  suggestion: 'Suggestion',
}

const TOPIC_STATUS: Record<MinutesItem['status'], string> = {
  open: 'Open',
  not_decided: 'Open',
  closed: 'Closed',
  dismissed: 'Closed',
}

// eslint-disable-next-line no-control-regex
const ILLEGAL_XML = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f￾￿]/g

const text = (value: string): string =>
  value
    .replace(ILLEGAL_XML, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')

const isoDate = (value: string): string => `${value.slice(0, 19)}Z`

function uuidV5(name: string): string {
  const hash = createHash('sha1').update(Buffer.from(NAMESPACE.replace(/-/g, ''), 'hex')).update(name, 'utf8').digest()
  const bytes = Uint8Array.from(hash.subarray(0, 16))
  bytes[6] = (bytes[6] & 0x0f) | 0x50
  bytes[8] = (bytes[8] & 0x3f) | 0x80
  const hex = Buffer.from(bytes).toString('hex')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}

const VERSION_XML = [
  '<?xml version="1.0" encoding="UTF-8"?>',
  '<Version VersionId="2.1" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">',
  '  <DetailedVersion>2.1</DetailedVersion>',
  '</Version>',
  '',
].join('\n')

const DECISION_WORDS: Record<MinutesItem['decision'], string | null> = {
  recorded: null,
  closed: 'Closed in the meeting, no change.',
  discussed: 'Discussed, still open.',
  raised: 'Raised in the meeting.',
  not_discussed: 'Not discussed.',
  none: null,
}

function markupXml(minutes: MinutesContent, item: MinutesItem, author: string): string {
  const guid = uuidV5(`${minutes.documentId}:${item.annotationId}`)
  const decision = item.decisionText ?? DECISION_WORDS[item.decision]
  const lines = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<Markup xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">',
    '  <Header>',
    '    <File isExternal="true">',
    `      <Filename>${text(minutes.sheet)}</Filename>`,
    `      <Date>${isoDate(minutes.asOf)}</Date>`,
    '    </File>',
    '  </Header>',
    `  <Topic Guid="${guid}" TopicType="${TOPIC_TYPE[item.kind]}" TopicStatus="${TOPIC_STATUS[item.status]}">`,
    `    <Title>${text(`${item.number} · ${item.title}`)}</Title>`,
    `    <Labels>${TOPIC_TYPE[item.kind]}</Labels>`,
    `    <CreationDate>${isoDate(minutes.asOf)}</CreationDate>`,
    `    <CreationAuthor>${text(author)}</CreationAuthor>`,
    ...(item.actionBy ? [`    <AssignedTo>${text(item.actionBy)}</AssignedTo>`] : []),
    ...(item.dueOn ? [`    <DueDate>${item.dueOn}T00:00:00Z</DueDate>`] : []),
    ...(decision ? [`    <Description>${text(decision)}</Description>`] : []),
    '  </Topic>',
  ]
  if (decision && minutes.meeting) {
    lines.push(
      `  <Comment Guid="${uuidV5(`${minutes.documentId}:${item.annotationId}:${minutes.asOf}`)}">`,
      `    <Date>${isoDate(minutes.asOf)}</Date>`,
      `    <Author>${text(author)}</Author>`,
      `    <Comment>${text(`Meeting ${minutes.meeting.day}: ${decision}`)}</Comment>`,
      '  </Comment>'
    )
  }
  lines.push('</Markup>', '')
  return lines.join('\n')
}

export function minutesBcf(minutes: MinutesContent, author: string): { filename: string; bytes: Uint8Array; topics: number } {
  const entries: ZipEntry[] = [{ path: 'bcf.version', content: VERSION_XML }]
  for (const item of minutes.items) {
    const guid = uuidV5(`${minutes.documentId}:${item.annotationId}`)
    entries.push({ path: `${guid}/`, content: '' })
    entries.push({ path: `${guid}/markup.bcf`, content: markupXml(minutes, item, author) })
  }
  const stem = fileSlug(minutes.sheet, { lowercase: false }) || 'sheet'
  return { filename: `minutes-${stem}-${minutes.day}.bcfzip`, bytes: createZip(entries), topics: minutes.items.length }
}
