/** What a project folder holds besides its documents: kept as a file in the project, never read. */
const FILED_UNREAD_EXTENSIONS = ['.dwg', '.dwf', '.dgn', '.rvt', '.pln', '.pla', '.skp', '.3dm', '.eml', '.msg'] as const

const OLDER_OFFICE_EXTENSIONS = ['.doc', '.xls', '.ppt', '.odt', '.ods', '.odp', '.rtf'] as const

/** What a project takes on top of the formats every upload takes, so that a whole project folder arrives. */
export const PROJECT_ONLY_EXTENSIONS: readonly string[] = [...OLDER_OFFICE_EXTENSIONS, ...FILED_UNREAD_EXTENSIONS]

const endsIn = (fileName: string, extensions: readonly string[]): boolean => {
  const name = fileName.toLowerCase()
  return extensions.some((extension) => name.endsWith(extension))
}

export const isFiledUnread = (fileName: string): boolean => endsIn(fileName, FILED_UNREAD_EXTENSIONS)

export const isFiledMail = (fileName: string): boolean => endsIn(fileName, ['.eml', '.msg'])

/** A CAD original, which can be read once it is also filed as DXF or PDF. */
export const isDrawingOriginal = (fileName: string): boolean => endsIn(fileName, ['.dwg', '.dwf', '.dgn'])

export const withoutFiledUnread = <F extends { fileName: string }>(files: readonly F[]): F[] => files.filter((file) => !isFiledUnread(file.fileName))
