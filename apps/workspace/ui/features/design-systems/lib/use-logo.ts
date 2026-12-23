'use client'

import { useEffect, useState } from 'react'

/** A look's logo as something an image can show: a file just picked, or one its route serves as a download. `version` asks for it again. */
export function useLogo(source: string | Blob | null, version: string | null = null): string | null {
  const [url, setUrl] = useState<string | null>(null)
  useEffect(() => {
    if (!source) return
    let made: string | null = null
    let current = true
    const file = typeof source === 'string' ? fetch(source).then(async (response) => (response.ok ? response.blob() : null)) : Promise.resolve(source)
    file
      .then((blob) => {
        if (!current || !blob) return
        made = URL.createObjectURL(new Blob([blob], { type: 'image/svg+xml' }))
        setUrl(made)
      })
      .catch(() => undefined)
    return () => {
      current = false
      setUrl(null)
      if (made) URL.revokeObjectURL(made)
    }
  }, [source, version])
  return source ? url : null
}
