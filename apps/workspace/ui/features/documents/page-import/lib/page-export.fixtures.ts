import { strToU8, zipSync } from 'fflate'
import type { ExportEntry } from './read-page-export'

export const HANDBOOK = 'a1b2c3d4e5f60718293a4b5c6d7e8f90'
export const FIRE = 'b1b2c3d4e5f60718293a4b5c6d7e8f91'
export const PROJECTS = 'c1b2c3d4e5f60718293a4b5c6d7e8f92'
export const SCHOOL = 'd1b2c3d4e5f60718293a4b5c6d7e8f93'
export const HOUSE = 'e1b2c3d4e5f60718293a4b5c6d7e8f94'

const HANDBOOK_TEXT = `# Bürohandbuch

<aside>
💡 Bitte zuerst lesen.

</aside>

[Brandschutz (Übersicht](B%C3%BCrohandbuch%20${HANDBOOK}/Brandschutz%20(%C3%9Cbersicht%20${FIRE}.md)

[Projekte](B%C3%BCrohandbuch%20${HANDBOOK}/Projekte%20${PROJECTS}.csv)

![Fassade Nord](B%C3%BCrohandbuch%20${HANDBOOK}/Untitled.png)

[Lageplan.pdf](B%C3%BCrohandbuch%20${HANDBOOK}/Lageplan.pdf)
`

const FIRE_TEXT = `# Brandschutz (Übersicht

Siehe [Bürohandbuch](../B%C3%BCrohandbuch%20${HANDBOOK}.md) und [Schulbau](Projekte%20${PROJECTS}/Schulbau%20${SCHOOL}.md).
`

const SCHOOL_TEXT = `# Schulbau

Status: Offen
Fläche: 1.200 m²

Die Schule steht am Hang.
`

const ROWS = `\uFEFFName,Status,Fläche\r\nSchulbau,Offen,"1.200 m²"\r\nWohnhaus,Fertig,"340 m²"\r\n`

export const EXPORT_FILES: Readonly<Record<string, string>> = {
  [`Bürohandbuch ${HANDBOOK}.md`]: HANDBOOK_TEXT,
  [`Bürohandbuch ${HANDBOOK}/Brandschutz (Übersicht ${FIRE}.md`]: FIRE_TEXT,
  [`Bürohandbuch ${HANDBOOK}/Projekte ${PROJECTS}.csv`]: ROWS,
  [`Bürohandbuch ${HANDBOOK}/Projekte ${PROJECTS}_all.csv`]: ROWS,
  [`Bürohandbuch ${HANDBOOK}/Projekte ${PROJECTS}/Schulbau ${SCHOOL}.md`]: SCHOOL_TEXT,
  [`Bürohandbuch ${HANDBOOK}/Projekte ${PROJECTS}/Wohnhaus ${HOUSE}.md`]: '# Wohnhaus\n\nStatus: Fertig\nFläche: 340 m²\n',
  [`Bürohandbuch ${HANDBOOK}/Untitled.png`]: 'png',
  [`Bürohandbuch ${HANDBOOK}/Lageplan.pdf`]: 'pdf',
}

const TYPES: Readonly<Record<string, string>> = { png: 'image/png', pdf: 'application/pdf', md: 'text/markdown', csv: 'text/csv' }

export const entriesOf = (files: Readonly<Record<string, string>>): ExportEntry[] =>
  Object.entries(files).map(([path, text]) => {
    const segments = path.split('/')
    const name = segments[segments.length - 1] as string
    return { segments, file: new File([text], name, { type: TYPES[name.split('.').pop() as string] ?? '' }) }
  })

export const zipBytes = (files: Readonly<Record<string, string | Uint8Array>>): Uint8Array =>
  zipSync(Object.fromEntries(Object.entries(files).map(([path, held]) => [path, typeof held === 'string' ? strToU8(held) : held])))

export const zipFile = (name: string, files: Readonly<Record<string, string | Uint8Array>>): File => new File([zipBytes(files) as BlobPart], name, { type: 'application/zip' })
