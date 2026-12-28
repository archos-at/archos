import { constants, zstdCompressSync, zstdDecompressSync } from 'node:zlib'
import { PAGE_BREAK } from './wording.ts'

const LEVEL = { params: { [constants.ZSTD_c_compressionLevel]: 3 } }

export const packPages = (pages: readonly string[]): Uint8Array => zstdCompressSync(pages.join(PAGE_BREAK), LEVEL)
export const unpackPages = (packed: Uint8Array): string[] => zstdDecompressSync(packed).toString('utf8').split(PAGE_BREAK)
