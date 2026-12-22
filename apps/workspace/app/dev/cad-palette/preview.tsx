'use client'

import { useEffect, useMemo, useState, type JSX } from 'react'
import { useSearchParams } from 'next/navigation'
import { CadClientProvider, CadDoorway } from '@/features/cad'
import { fakeCadClient, isSceneName, SCENES, type CadScene, type SceneName } from '../_fixtures/cad'
import { CadFrame } from '../_fixtures/cad-frame'

const WIDTHS = [320, 400, 480] as const

const PROJECTS = [
  'Wohnbau Lindengasse',
  'Volksschule Hietzing',
  'Umbau Praxis Mariahilf',
  'Dachausbau Neubaugasse',
  'Bürohaus Donaustadt',
  'Kindergarten Aspern',
  'Einfamilienhaus Mödling',
]

export function CadPalettePreview(): JSX.Element {
  const params = useSearchParams()
  const scene = params?.get('scene') ?? null
  return isSceneName(scene) ? (
    <CadFrame>
      <Scene name={scene} />
    </CadFrame>
  ) : (
    <Overview query={params?.toString() ?? ''} />
  )
}

function Scene({ name }: { name: SceneName }): JSX.Element | null {
  const scene: CadScene = SCENES[name]
  const client = useMemo(() => fakeCadClient(scene), [scene])
  const [ready, setReady] = useState(false)
  const [entered, setEntered] = useState<string | null>(null)

  useEffect(() => {
    const { host } = scene
    if (host) {
      window.CadHost = {
        getStatus: () =>
          Promise.resolve(
            JSON.stringify({
              type: 'status',
              state: host,
              personName: null,
              organizationName: null,
              projectName: null,
              message: null,
            })
          ),
        connect: () => Promise.resolve(null),
        disconnect: () => Promise.resolve(null),
        openInBrowser: () => Promise.resolve(null),
      }
    }
    const real = window.fetch
    window.fetch = (input, init) =>
      String(input) === '/api/projects'
        ? Promise.resolve(
            Response.json(
              (scene.projects ?? PROJECTS).map((project, index) => ({ id: `project-${index}`, name: project }))
            )
          )
        : real(input, init)
    setReady(true)
    return () => {
      window.fetch = real
      delete window.CadHost
    }
  }, [scene])

  if (!ready) return null
  return (
    <CadClientProvider value={client}>
      {entered ? (
        <main className="p-6 text-sm">{`/app/projects/${entered}/chat`}</main>
      ) : (
        <CadDoorway onProject={setEntered} />
      )}
    </CadClientProvider>
  )
}

function Overview({ query }: { query: string }): JSX.Element {
  return (
    <main className="bg-desk flex min-h-dvh flex-col gap-10 p-8">
      {Object.keys(SCENES).map((name) => (
        <section key={name} className="flex flex-col gap-3">
          <h2 className="text-sm font-semibold">{name}</h2>
          <div className="flex flex-wrap items-start gap-6">
            {WIDTHS.map((width) => (
              <iframe
                key={width}
                title={`${name} ${width}`}
                src={`/dev/cad-palette?${new URLSearchParams([...new URLSearchParams(query), ['scene', name]])}`}
                width={width}
                height={760}
                loading="lazy"
                className="bg-background shadow-sm"
              />
            ))}
          </div>
        </section>
      ))}
    </main>
  )
}
