import type { Pages } from './binary.ts'
import { decodeEntities } from './xml.ts'

const LETTERS = 'AOUaou'
const NAMED: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0', szlig: 'ß', euro: '€', sup2: '²', sup3: '³', deg: '°', ndash: '–', mdash: '—', hellip: '…',
  shy: '\u00ad', bdquo: '„', ldquo: '“', rdquo: '”', lsquo: '‘', rsquo: '’', bull: '•', middot: '·', sect: '§', eacute: 'é', egrave: 'è', agrave: 'à', copy: '©', times: '×',
  ...Object.fromEntries([...LETTERS].map((letter) => [`${letter}uml`, `${letter}\u0308`.normalize('NFC')])),
}

/** The words of a web page or an HTML mail, a line for everything that starts a line. */
export const webText = (html: string): string =>
  decodeEntities(
    html
      .replace(/<!--[\s\S]*?-->/g, '')
      .replace(/<(script|style|head|title)\b[\s\S]*?<\/\1\s*>/gi, '')
      .replace(/\s+/g, ' ')
      .replace(/<\/t[dh]\s*>/gi, '\t')
      .replace(/<(?:br|\/p|\/div|\/tr|\/h[1-6]|\/li|\/table)\b[^>]*>/gi, '\n')
      .replace(/<[^>]*>/g, ''),
    NAMED,
  ).replace(/\n +/g, '\n')

export const readWeb = (html: string): Pages => [webText(html)]
