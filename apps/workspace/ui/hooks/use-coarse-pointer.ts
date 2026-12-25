'use client'

import { useMediaQuery } from './use-media-query'

export const useCoarsePointer = (): boolean => useMediaQuery('(pointer: coarse)')
