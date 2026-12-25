const TEMPLATES: Readonly<Record<string, string>> = { '.dotx': '.docx', '.potx': '.pptx' }
const READABLE = ['.docx', '.pptx', '.pdf', ...Object.keys(TEMPLATES)]

/** What a look can be taken from in the chat. */
export const LOOK_FILES = READABLE.join(',')

const extensionOf = (file: File): string => /\.[^.]+$/.exec(file.name.toLowerCase())?.[0] ?? ''

export const isLookFile = (file: File): boolean => READABLE.includes(extensionOf(file))

const CONTENT_TYPES = '[Content_Types].xml'

/** An Office template as the document it would open as, because a chat takes documents. */
async function opened(file: File): Promise<File> {
  const as = TEMPLATES[extensionOf(file)]
  if (!as) return file
  const { strFromU8, strToU8, unzipSync, zipSync } = await import('fflate')
  const parts = unzipSync(new Uint8Array(await file.arrayBuffer()))
  const types = strFromU8(parts[CONTENT_TYPES]).replace(/\.template\.main\+xml/g, as === '.docx' ? '.document.main+xml' : '.presentation.main+xml')
  const bytes = zipSync({ ...parts, [CONTENT_TYPES]: strToU8(types) })
  return new File([bytes as Uint8Array<ArrayBuffer>], file.name.slice(0, -as.length) + as)
}

/** The files a look can be taken from, ready for the chat, and the names of those it cannot. */
export async function takeLookFiles(files: readonly File[]): Promise<{ taken: File[]; refused: string[] }> {
  const read = await Promise.all(files.map(async (file) => (isLookFile(file) ? opened(file).catch(() => null) : null)))
  return {
    taken: read.filter((file) => file !== null),
    refused: files.filter((_, at) => read[at] === null).map((file) => file.name),
  }
}
