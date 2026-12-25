'use client'

import { type RefObject, useCallback, useEffect, useRef, useState } from 'react'
import { isZdrListUnavailableResponse } from '@/lib/model-config/rejections'

const TYPING_PAUSE_MS = 300

export type ModelSearchFailure = 'zdr_list_unavailable' | 'other'

type ModelSearchAnswer<TModel> =
  | { models: TModel[]; zdrFiltered: boolean; failure: null }
  | { models: null; zdrFiltered: false; failure: ModelSearchFailure }

export interface ModelSearch<TModel> {
  query: string
  onQueryChange: (value: string) => void
  models: TModel[] | null
  zdrFiltered: boolean
  failure: ModelSearchFailure | null
  loading: boolean
  inputRef: RefObject<HTMLInputElement | null>
}

async function searchModels<TModel>(url: string): Promise<ModelSearchAnswer<TModel>> {
  try {
    const res = await fetch(url)
    if (!res.ok) {
      const failure = (await isZdrListUnavailableResponse(res)) ? 'zdr_list_unavailable' : 'other'
      return { models: null, zdrFiltered: false, failure }
    }
    const body = (await res.json()) as { models: TModel[]; catalogSource?: { zdrOnly?: boolean } }
    return { models: body.models, zdrFiltered: body.catalogSource?.zdrOnly === true, failure: null }
  } catch {
    return { models: null, zdrFiltered: false, failure: 'other' }
  }
}

export function useModelSearch<TModel>(endpoint: string, groupId: string): ModelSearch<TModel> {
  const [query, setQuery] = useState('')
  const [answer, setAnswer] = useState<ModelSearchAnswer<TModel> | null>(null)
  const [loading, setLoading] = useState(true)
  const newestRequest = useRef(0)
  const typingPause = useRef<ReturnType<typeof setTimeout> | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  const search = useCallback(
    async (q: string): Promise<void> => {
      const request = ++newestRequest.current
      setLoading(true)
      const found = await searchModels<TModel>(
        `${endpoint}?group=${encodeURIComponent(groupId)}&q=${encodeURIComponent(q)}`
      )
      if (request !== newestRequest.current) return
      setAnswer(found)
      setLoading(false)
    },
    [endpoint, groupId]
  )

  useEffect(() => {
    void search('')
    inputRef.current?.focus()
  }, [search])

  useEffect(
    () => () => {
      if (typingPause.current) clearTimeout(typingPause.current)
    },
    []
  )

  const onQueryChange = (value: string): void => {
    setQuery(value)
    if (typingPause.current) clearTimeout(typingPause.current)
    typingPause.current = setTimeout(() => void search(value), TYPING_PAUSE_MS)
  }

  return {
    query,
    onQueryChange,
    models: answer?.models ?? null,
    zdrFiltered: answer?.zdrFiltered ?? false,
    failure: answer?.failure ?? null,
    loading,
    inputRef,
  }
}
