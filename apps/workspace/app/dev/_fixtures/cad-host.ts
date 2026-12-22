'use client'

import { useEffect, useState } from 'react'
import { ifcId } from './cad-model'
import { markOnModel, viewOf } from './cad-marks'
import type { CadScene } from './cad-scenes'

const PROJECTS = [
  'Wohnbau Lindengasse',
  'Volksschule Hietzing',
  'Umbau Praxis Mariahilf',
  'Dachausbau Neubaugasse',
  'Bürohaus Donaustadt',
  'Kindergarten Aspern',
  'Einfamilienhaus Mödling',
]

/** Puts the page into the program a scene describes; true once it is there. */
export function useSceneHost(scene: CadScene | null): boolean {
  const [ready, setReady] = useState(false)
  useEffect(() => {
    if (scene?.host) {
      const line = JSON.stringify({ type: 'status', ...scene.host })
      window.CadHost = {
        getStatus: () => Promise.resolve(line),
        connect: () => Promise.resolve(null),
        disconnect: () => Promise.resolve(null),
        openInBrowser: () => Promise.resolve(null),
      }
    }
    if (scene?.offline) Object.defineProperty(navigator, 'onLine', { value: false, configurable: true })
    const real = window.fetch
    window.fetch = (input, init) => {
      const address = String(input)
      if (scene?.signedOut && address === '/api/user/session') return Promise.resolve(new Response(null, { status: 401 }))
      if (address === '/api/projects')
        return Promise.resolve(Response.json((scene?.projects ?? PROJECTS).map((name, index) => ({ id: `project-${index}`, name }))))
      if (scene?.marks && address.includes('/annotations?'))
        return Promise.resolve(Response.json({ marks: Array.from({ length: scene.marks }, (_, index) => markOnModel(index + 1)), issues: [], nextCursor: null }))
      if (scene?.marks && address.includes('/viewpoint')) return Promise.resolve(Response.json({ viewpoint: viewOf('mark', [ifcId(1)]) }))
      return real(input, init)
    }
    setReady(true)
    return () => {
      window.fetch = real
      delete window.CadHost
    }
  }, [scene])
  return ready
}
