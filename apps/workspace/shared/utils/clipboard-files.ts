function holdsWords(html: string): boolean {
  const copied = new DOMParser().parseFromString(html, 'text/html')
  for (const element of copied.querySelectorAll('style, script, title')) element.remove()
  return (copied.body.textContent ?? '').trim() !== ''
}

/** The files a person copied. A spreadsheet puts a picture of its cells beside their text: there the text is meant. */
export const filesMeant = (data: DataTransfer | null): File[] =>
  data && data.files.length > 0 && !holdsWords(data.getData('text/html')) ? Array.from(data.files) : []
