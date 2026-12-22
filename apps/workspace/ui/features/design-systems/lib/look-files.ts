/** What a look can be taken from in the chat. */
export const LOOK_FILES = '.docx,.pptx,.pdf'

export const isLookFile = (file: File): boolean =>
  LOOK_FILES.split(',').some((extension) => file.name.toLowerCase().endsWith(extension))
