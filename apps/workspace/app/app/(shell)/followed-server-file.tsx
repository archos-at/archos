'use client'

import { useCallback, useEffect, useState, type JSX } from 'react'
import dynamic from 'next/dynamic'
import { useRouter } from 'next/navigation'
import { WhileOpen } from '@/components/ui/while-open'
import { serverFileIn, type LinkedServerFile as Linked } from '@/features/file-server/lib/address'
import { showServerFiles } from '@/shared/navigation/server-file-link'

const LinkedServerFile = dynamic(() => import('@/features/file-server').then((module) => module.LinkedServerFile), { ssr: false })

/** Shows a file of the office's server over the page its link stands on, so an answer stays where it is while its source is read. */
export function FollowedServerFile(): JSX.Element {
  const router = useRouter()
  const [followed, setFollowed] = useState<{ href: string; linked: Linked } | null>(null)
  useEffect(
    () =>
      showServerFiles((href) => {
        const linked = serverFileIn(href)
        if (linked) setFollowed({ href, linked })
        return linked !== null
      }),
    []
  )
  const close = useCallback(() => setFollowed(null), [])
  const leave = useCallback(
    (href: string) => {
      setFollowed(null)
      router.push(href)
    },
    [router]
  )
  return (
    <WhileOpen value={followed}>
      {({ href, linked }, open) => <LinkedServerFile linked={linked} open={open} onClose={close} onNotThere={() => leave(href)} />}
    </WhileOpen>
  )
}
