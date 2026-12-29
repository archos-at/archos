'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { usePathname } from 'next/navigation'
import { openLayer } from '@/shared/navigation/layer-steps'
import { serverHref } from '@/shared/navigation/server-href'
import { placeOfAddress, type ServerAddress } from '../lib/address'

export interface ServerSteps extends ServerAddress {
  openFolder: (path: string) => void
  /** Shows a file over its folder: Back closes it, and the address leads anybody else to it. */
  openFile: (path: string) => void
  closeFile: () => void
}

/** The place in the address. Opening a folder is a step in the history, so going back leads out of it again. */
export function useServerAddress(projectId: string): ServerSteps {
  const linked = usePathname() ?? ''
  const [seen, setSeen] = useState(linked)
  const [address, setAddress] = useState(linked)
  if (linked !== seen) {
    setSeen(linked)
    setAddress(linked)
  }
  const named = placeOfAddress(projectId, address)
  const { file } = named
  // A file found by a search lies in another folder than the one it is opened over.
  const [under, setUnder] = useState<{ file: string; folder: string } | null>(null)
  const folder = under !== null && under.file === file ? under.folder : named.folder
  const leaveFile = useRef<(() => void) | null>(null)

  const show = useCallback((next: string): void => {
    setAddress(next)
    window.history.replaceState(null, '', next)
  }, [])
  const openFolder = useCallback(
    (path: string): void => {
      const next = serverHref(projectId, path)
      setAddress(next)
      window.history.pushState(null, '', next)
    },
    [projectId]
  )
  const closeFile = useCallback((): void => {
    show(serverHref(projectId, folder))
    leaveFile.current?.()
    leaveFile.current = null
  }, [show, projectId, folder])
  const openFile = (path: string): void => {
    leaveFile.current ??= openLayer(() => {
      closeFile()
      return true
    })
    setUnder({ file: path, folder })
    show(serverHref(projectId, path))
  }

  useEffect(
    () => () => {
      leaveFile.current?.()
      leaveFile.current = null
    },
    []
  )
  return { folder, file, openFolder, openFile, closeFile }
}
