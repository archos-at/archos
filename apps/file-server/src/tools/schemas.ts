import { z } from 'zod'

export const LIMITS = { rows: 5000, readPaths: 100, readCharacters: 4_000_000, named: 50, unopened: 500, linesOfAFile: 50 } as const
const PATH_CHARACTERS = 4000

const folder = z.string().min(1).max(PATH_CHARACTERS).describe('Where to look: the name of a shared folder, then the way below it, such as `Projekte/2024_017 Lindengasse`. Every other path is relative to it.')
const path = z.string().max(PATH_CHARACTERS)
const startPath = path.optional().describe('A folder below `folder` to look in instead.')
const sort = z.enum(['name', 'newest']).default('name').describe('`newest` puts the file changed last first.')
const offset = z.number().int().min(0).default(0).describe('Rows to skip: `next_offset` of the answer before.')
const limit = z.number().int().min(1).max(LIMITS.rows).default(500)
const day = z.union([z.iso.date(), z.iso.datetime({ offset: true }), z.iso.datetime({ local: true })])
const folderId = z.string().regex(/^[0-9a-f]{32}$/)
const pagesWritten = z.string().max(400).regex(/^\s*\d+(\s*-\s*\d+)?(\s*,\s*\d+(\s*-\s*\d+)?)*\s*$/, 'Pages are written as 3, 3-5 or 3,7,11.')

export const inputSchemas = {
  list: z.object({
    folder,
    path: startPath,
    depth: z.number().int().min(1).max(20).default(1).describe('1 is the folder itself, 20 everything below it.'),
    name_contains: z.string().max(400).optional().describe('Only files with every one of these words in their name, in any order; case, accents and two-letter umlauts do not matter.'),
    changed_since: day.optional().describe('Only files changed since this date (YYYY-MM-DD) or moment.'),
    with_ids: z.boolean().optional().describe('Also answer the `id` of each folder, which stays the same when it is renamed or moved.'),
    id: folderId.optional().describe('Only the folder with this `id`, wherever it lies down to `depth`.'),
    sort,
    offset,
    limit,
  }),
  glob: z.object({
    folder,
    pattern: z.string().min(1).max(1000).describe('`*`, `**`, `?`, `[abc]`, `{a,b}`. Without a slash it is about the file name at any depth (`*S-101*`), with one about the way from the start (`Pläne/**/*.pdf`).'),
    path: startPath,
    sort,
    offset,
    limit,
  }),
  grep: z.object({
    folder,
    pattern: z.string().min(1).max(1000).describe('The wording, or a regular expression with `mode: regex`.'),
    path: path.optional().describe('A folder, or one file, below `folder` to search instead.'),
    glob: z.string().min(1).max(1000).optional().describe('Only files whose name fits, written as for `glob`.'),
    mode: z.enum(['exact', 'regex']).default('exact').describe('`exact` ignores case, accents, two-letter umlauts, line breaks, hyphenation and spacing. `regex` ignores case and goes line by line unless the pattern itself matches a line break.'),
    output_mode: z.enum(['files_with_matches', 'content', 'count']).default('files_with_matches').describe('`content` adds the lines around each match.'),
    context: z.number().int().min(0).max(3).default(0).describe('Lines before and after each match, with `content`.'),
    max_count: z.number().int().min(1).max(5000).optional().describe(`Lines of one file at most, with \`content\`; ${LIMITS.linesOfAFile} without it. \`count\` always says how often it stands there.`),
    offset,
    limit,
  }),
  read: z.object({
    folder,
    paths: z.array(path.min(1)).min(1).max(LIMITS.readPaths).describe('Files, as a listing or a search spells them.'),
    pages: pagesWritten.optional().describe('Such as `3`, `3-5` or `3,7,11`, for each of the files. A page is a slide of a presentation and a sheet of a workbook.'),
    max_characters: z.number().int().min(1).max(LIMITS.readCharacters).default(LIMITS.readCharacters).describe('Over all files together.'),
  }),
  send: z.object({
    folder,
    path: path.min(1),
    max_bytes: z.number().int().min(1),
    fingerprint: z.boolean().optional(),
  }),
  save: z.object({
    folder,
    path: path.min(1),
    size: z.number().int().min(0),
    sha256: z.string().regex(/^[0-9a-f]{64}$/i),
  }),
} as const

export type ToolName = keyof typeof inputSchemas
export type Input<Tool extends ToolName> = z.output<(typeof inputSchemas)[Tool]>

const count = z.number().int().min(0)
const moment = z.string()
const located = { path: z.string(), size: count, modified: moment }
const unopened = z.array(z.string()).optional().describe('Folders and links that could not be opened: what is in them is missing here. Named in full up to 500.')
const nextOffset = count.optional().describe('There are more rows from here.')
const complete = z.boolean().describe('False when rows follow or something could not be opened or read.')
const some = z.object({ count, paths: z.array(z.string()).describe('At most 50 of them.') })
const page = { page: z.number().int().min(1), text: z.string() }

export const READ_PROBLEMS = ['not_found', 'refused', 'no_text', 'unreadable', 'locked', 'kind', 'timeout'] as const
export const SEND_PROBLEMS = ['not_found', 'refused', 'unreadable', 'too_large', 'changed'] as const

export const outputSchemas = {
  list: z.object({
    entries: z.array(
      z.object({
        path: z.string(),
        kind: z.enum(['folder', 'file']),
        size: count.optional(),
        files: count.optional().describe('Files below a folder at any depth. Left out when counting would have taken too long.'),
        modified: moment,
        id: folderId.optional(),
      }),
    ),
    id: folderId.optional().describe('Of the listed folder itself, with `with_ids`.'),
    total: count,
    complete,
    next_offset: nextOffset,
    unopened,
  }),
  glob: z.object({ files: z.array(z.object(located)), total: count, complete, next_offset: nextOffset, unopened }),
  grep: z.object({
    files: z.array(z.object({ ...located, count, pages: z.array(count), lines: z.array(z.object(page)).optional() })),
    total: count,
    complete,
    next_offset: nextOffset,
    searched: count.describe('Files whose text was searched.'),
    without_text: some.describe('Scans, drawings without letters, locked and broken files: only a look tells what they say.'),
    partly_read: some.optional().describe('Searched, but some of their pages are scans or could not be read.'),
    not_read_yet: some.describe('There was no time to read these for the first time. Ask again: it goes on from there.'),
    unopened,
  }),
  read: z.object({
    files: z.array(
      z.object({
        path: z.string(),
        size: count.optional(),
        modified: moment.optional(),
        pages: count.optional(),
        text: z.array(z.object(page)),
        cut: z.boolean().describe('`max_characters` ended it early. Ask again with `pages` from the last one here on, which may itself be shortened.'),
        without_text: z.array(count).optional().describe('Pages that show something but hold no text, or could not be read.'),
        problem: z.enum(READ_PROBLEMS).optional(),
      }),
    ),
  }),
  send: z.object({ path: z.string(), size: count.optional(), modified: moment.optional(), sha256: z.string().optional(), problem: z.enum(SEND_PROBLEMS).optional() }),
  save: z.object(located),
} as const

export type Output<Tool extends ToolName> = z.output<(typeof outputSchemas)[Tool]>

export const descriptions: Record<ToolName, { title: string; description: string; readOnly: boolean }> = {
  list: {
    title: 'List a folder',
    description:
      'What is in a folder of the office’s file server: subfolders with how many files lie below them, files with size and date. `depth` goes deeper, folder by folder. With `name_contains`, `changed_since` or `sort: newest` only files are answered, as one list. Dates are when a file was last changed, which copying to another disk can alter; a folder has the date of the newest file below it. System and temporary files are left out, and so are folders the office keeps to itself.',
    readOnly: true,
  },
  glob: {
    title: 'Find files by name',
    description: 'Files by name pattern anywhere below a folder of the office’s file server, with size and date. Case, accents and the two-letter forms of umlauts do not matter: `*Tuer*` finds `Türliste.xlsx`.',
    readOnly: true,
  },
  grep: {
    title: 'Search inside files',
    description:
      'Wording inside the files of the office’s file server: PDF, Word, Excel, PowerPoint (also from before 2007), OpenDocument, RTF, mails and plain text. Answers which files hold it, how often and on which pages. It finds words, not meanings: try the words the office would use, and abbreviations. A workbook’s numbers are written `1234.5` and its dates `2026-12-18`, however the office formats them. The answer says what it could not search: `without_text` names scans and closed files, `partly_read` files with some pages that are scans or could not be read, `not_read_yet` files still to be read for the first time, and asking again goes on with them. Only when all three are empty and `complete` is true does nothing found mean that it stands nowhere.',
    readOnly: true,
  },
  read: {
    title: 'Read files',
    description:
      'The text of up to 100 files of the office’s file server at once, page by page. Each file has its own answer: `problem` says why one could not be read (`no_text` is a scan or a drawing without letters, `locked` has a password, `kind` holds no text such as a photo or a CAD drawing, `timeout` was not finished in time and is there when asked again) and never fails the others.',
    readOnly: true,
  },
  send: { title: 'Send a file', description: 'Sends the file itself to the workspace.', readOnly: true },
  save: { title: 'Save a new file', description: 'Puts one new file into an existing folder. Never replaces, renames or removes one.', readOnly: false },
}
