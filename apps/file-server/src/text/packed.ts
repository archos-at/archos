import { constants, zstdCompressSync, zstdDecompressSync } from 'node:zlib'
import { PAGE_BREAK } from './wording.ts'

const LEVEL = { params: { [constants.ZSTD_c_compressionLevel]: 3 } }

export const packText = (text: string): Uint8Array => zstdCompressSync(text, LEVEL)
export const packPages = (pages: readonly string[]): Uint8Array => packText(pages.join(PAGE_BREAK))
export const unpackText = (packed: Uint8Array): string => zstdDecompressSync(packed).toString('utf8')
export const unpackPages = (packed: Uint8Array): string[] => unpackText(packed).split(PAGE_BREAK)
