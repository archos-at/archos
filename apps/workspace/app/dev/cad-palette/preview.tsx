'use client'

import { useMemo, useState, type JSX } from 'react'
import { useSearchParams } from 'next/navigation'
import { CadClientProvider, CadDoorway, CadSwitchedOff } from '@/features/cad'
import { fakeCadClient, isSceneName, SCENES, sceneNamed, type SceneName } from '../_fixtures/cad'
import { CadFrame } from '../_fixtures/cad-frame'
import { useSceneHost } from '../_fixtures/cad-host'

const WIDTHS = [320, 400, 480] as const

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
  const scene = sceneNamed(name)
  const client = useMemo(() => fakeCadClient(scene), [scene])
  const ready = useSceneHost(scene)
  const [entered, setEntered] = useState<string | null>(null)

  if (!ready) return null
  if (scene.switchedOff) return <CadSwitchedOff />
  return (
    <CadClientProvider value={client}>
      {entered ? (
        <main className="p-6 text-sm">{`/app/projects/${entered}/chat?new=1`}</main>
      ) : (
        <CadDoorway onProject={setEntered} office={scene.office} relink={scene.relink} install={scene.install} />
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
