'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { deleteAnnotationPhoto, uploadAnnotationPhoto, type PhotoUpload } from '@/lib/annotation-photos/client'
import { MAX_PHOTOS_PER_MESSAGE, PHOTO_REFUSALS, type AnnotationPhotoView, type PhotoRefusal } from '@/lib/annotation-photos/wire'
import { AnnotationRequestError } from '@/lib/annotations/client'
import { photoFilesOf, preparePhoto } from '../lib/annotation-photo'

export type PhotoProblem = PhotoRefusal | 'too-many' | 'failed'

/** Where a writer's photos go: the office's routes by default, a guest's own through the guest session. */
export interface PhotoTransport {
  upload: (upload: PhotoUpload) => Promise<AnnotationPhotoView>
  remove: (photoId: string) => Promise<unknown>
}

export interface DraftPhoto {
  key: string
  previewUrl: string | null
  state: 'uploading' | 'ready' | 'sending'
}

export interface AnnotationPhotos {
  drafts: readonly DraftPhoto[]
  uploading: boolean
  canAdd: boolean
  problem: PhotoProblem | null
  add: (files: Iterable<File>) => void
  remove: (key: string) => void
  dismissProblem: () => void
  /** The ready photos' ids for the message being sent; they stay in place until `settle`. */
  take: () => string[]
  /** After the send: gone with the message when it was written, back to ready when it was not. */
  settle: (written: boolean) => void
}

interface Entry extends DraftPhoto {
  id: string | null
  dropped: boolean
}

const isRefusal = (reason: string | null): reason is PhotoRefusal => (PHOTO_REFUSALS as readonly (string | null)[]).includes(reason)

const problemOf = (error: unknown): PhotoProblem =>
  error instanceof AnnotationRequestError && isRefusal(error.reason) ? error.reason : 'failed'

const revoke = (entry: Entry): void => {
  if (entry.previewUrl) URL.revokeObjectURL(entry.previewUrl)
}

export function useAnnotationPhotos(documentId: string, transport?: PhotoTransport): AnnotationPhotos {
  const [entries, setEntries] = useState<readonly Entry[]>([])
  const [problem, setProblem] = useState<PhotoProblem | null>(null)
  const live = useRef<readonly Entry[]>([])
  const mounted = useRef(true)
  const next = useRef(0)
  const send = useMemo<PhotoTransport>(
    () =>
      transport ?? {
        upload: (upload) => uploadAnnotationPhoto(documentId, upload),
        remove: (photoId) => deleteAnnotationPhoto(documentId, photoId),
      },
    [documentId, transport]
  )
  const sendRef = useRef(send)
  useEffect(() => {
    sendRef.current = send
  }, [send])

  const commit = useCallback((change: (current: readonly Entry[]) => readonly Entry[]) => {
    live.current = change(live.current)
    if (mounted.current) setEntries(live.current)
  }, [])

  const forget = useCallback((id: string) => {
    void sendRef.current.remove(id).catch(() => undefined)
  }, [])

  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      for (const entry of live.current) {
        revoke(entry)
        if (entry.state === 'ready' && entry.id) forget(entry.id)
      }
      live.current = live.current.map((entry) => ({ ...entry, dropped: true }))
    }
  }, [forget])

  const upload = useCallback(
    async (key: string, file: File) => {
      const prepared = await preparePhoto(file)
      const waiting = live.current.find((entry) => entry.key === key)
      if (!waiting || waiting.dropped) return
      if (!prepared.ok) {
        commit((current) => current.filter((entry) => entry.key !== key))
        setProblem(prepared.reason)
        return
      }
      const previewUrl = URL.createObjectURL(prepared.thumbnail ?? prepared.photo)
      commit((current) => current.map((entry) => (entry.key === key ? { ...entry, previewUrl } : entry)))
      try {
        const photo = await sendRef.current.upload({ photo: prepared.photo, thumbnail: prepared.thumbnail })
        const entry = live.current.find((candidate) => candidate.key === key)
        if (!entry || entry.dropped) {
          forget(photo.id)
          return
        }
        commit((current) => current.map((candidate) => (candidate.key === key ? { ...candidate, id: photo.id, state: 'ready' as const } : candidate)))
      } catch (error) {
        const entry = live.current.find((candidate) => candidate.key === key)
        if (entry) revoke(entry)
        commit((current) => current.filter((candidate) => candidate.key !== key))
        if (mounted.current) setProblem(problemOf(error))
      }
    },
    [commit, forget]
  )

  const add = useCallback(
    (files: Iterable<File>) => {
      const all = [...files]
      const photos = photoFilesOf(all)
      const room = Math.max(0, MAX_PHOTOS_PER_MESSAGE - live.current.length)
      setProblem(photos.length < all.length ? 'not-an-image' : photos.length > room ? 'too-many' : null)
      const taken = photos.slice(0, room).map((file) => ({ file, key: `photo-${(next.current += 1)}` }))
      if (taken.length === 0) return
      commit((current) => [...current, ...taken.map(({ key }) => ({ key, previewUrl: null, id: null, state: 'uploading' as const, dropped: false }))])
      for (const { key, file } of taken) void upload(key, file)
    },
    [commit, upload]
  )

  const remove = useCallback(
    (key: string) => {
      const entry = live.current.find((candidate) => candidate.key === key)
      if (!entry || entry.state === 'sending') return
      revoke(entry)
      if (entry.id) forget(entry.id)
      commit((current) => current.filter((candidate) => candidate.key !== key))
    },
    [commit, forget]
  )

  const take = useCallback(() => {
    const ready = live.current.filter((entry) => entry.state === 'ready' && entry.id)
    commit((current) => current.map((entry) => (ready.includes(entry) ? { ...entry, state: 'sending' as const } : entry)))
    return ready.map((entry) => entry.id as string)
  }, [commit])

  const settle = useCallback(
    (written: boolean) => {
      if (written) {
        for (const entry of live.current) if (entry.state === 'sending') revoke(entry)
        commit((current) => current.filter((entry) => entry.state !== 'sending'))
      } else {
        commit((current) => current.map((entry) => (entry.state === 'sending' ? { ...entry, state: 'ready' as const } : entry)))
      }
    },
    [commit]
  )

  const dismissProblem = useCallback(() => setProblem(null), [])

  return useMemo(
    () => ({
      drafts: entries,
      uploading: entries.some((entry) => entry.state === 'uploading'),
      canAdd: entries.length < MAX_PHOTOS_PER_MESSAGE,
      problem,
      add,
      remove,
      dismissProblem,
      take,
      settle,
    }),
    [entries, problem, add, remove, dismissProblem, take, settle]
  )
}
