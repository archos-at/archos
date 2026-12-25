import { v5 as uuidv5 } from 'uuid'

export const CORPUS_ORGANIZATION = 'platform'
export const CORPUS_IDS = '6f1f3c52-5d0e-4d7b-9a55-0c1e7d0b6a11'

/** The id an agent is given for a file of the base corpus. */
export const corpusDocumentId = (fileName: string): string => uuidv5(`document\0${fileName}`, CORPUS_IDS)

export const corpusFileId = (fileName: string, sha256: string): string => uuidv5(`file\0${fileName}\0${sha256}`, CORPUS_IDS)

/** Where a base-knowledge file lies in the file service; `fileId` null while it has no stored bytes. */
export const corpusStoredFile = ({ fileName, currentSha256 }: { fileName: string; currentSha256: string | null }) => ({
  organizationId: CORPUS_ORGANIZATION,
  fileId: currentSha256 === null ? null : corpusFileId(fileName, currentSha256),
})
