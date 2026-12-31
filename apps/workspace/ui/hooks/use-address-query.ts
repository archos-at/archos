'use client'

import { useEffect, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import { settleAddress } from '@/shared/utils/settle-address'

export const ADDRESS_QUERY_PARAM = 'q'
export const ADDRESS_QUERY_SETTLE_MS = 300

const writeQuery = (query: string): void => {
  const url = new URL(window.location.href)
  if (query === '') url.searchParams.delete(ADDRESS_QUERY_PARAM)
  else url.searchParams.set(ADDRESS_QUERY_PARAM, query)
  window.history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`)
}

/** What a list is searched for, kept over a reload and in a copied link. */
export function useAddressQuery(): readonly [string, (query: string) => void] {
  const inAddress = useSearchParams()?.get(ADDRESS_QUERY_PARAM) ?? ''
  const [query, setQuery] = useState(inAddress)
  const wanted = query.trim()
  useEffect(() => {
    if (wanted === inAddress) return
    const timer = setTimeout(() => settleAddress(() => writeQuery(wanted)), ADDRESS_QUERY_SETTLE_MS)
    return () => clearTimeout(timer)
  }, [inAddress, wanted])
  return [query, setQuery]
}
