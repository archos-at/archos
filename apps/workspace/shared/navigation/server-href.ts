/** The document from whose page a file on the server was opened: closing the file leads back to it. */
export const SEEN_FROM_PARAM = 'seenFrom'

/** The page for a folder or a file on the office's server: `/server/Lindengasse/Pläne` is `…/files/server/Lindengasse/Pl%C3%A4ne`. */
export const serverHref = (projectId: string, path: string, { seenFrom }: { seenFrom?: string } = {}): string =>
  ['/app/projects', projectId, 'files', ...path.split('/').filter(Boolean)].map((step, at) => (at === 0 ? step : encodeURIComponent(step))).join('/') + (seenFrom ? `?${SEEN_FROM_PARAM}=${encodeURIComponent(seenFrom)}` : '')
