import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { APP_VIEWS, type AppViewName } from '@/lib/agent-api/catalog/app-views'
import type { DrawnHouse } from './house-model'
import { McpAppsPreview } from './preview'

async function viewDocuments(): Promise<Record<AppViewName, string> | null> {
  try {
    const built = await Promise.all(APP_VIEWS.map(async (view) => [view.name, await readFile(join(process.cwd(), 'mcp-app-views', view.file), 'utf8')] as const))
    return Object.fromEntries(built) as Record<AppViewName, string>
  } catch {
    return null
  }
}

const HOUSE = '../../packages/ifc-spatial-py/tests/fixtures/Ifc4_SampleHouse.ifc'

async function drawnHouse(): Promise<DrawnHouse> {
  const source = new Uint8Array(await readFile(join(process.cwd(), HOUSE)))
  const [{ extractIfcModel }, { meshesOf, shapeParts }] = await Promise.all([import('@/lib/bim/extract'), import('@/lib/bim/model-shape')])
  const { elements } = await extractIfcModel(source.slice().buffer, 'Musterhaus.ifc', { elementLimit: 5_000 })
  const parts = shapeParts(await meshesOf(source), new Map(elements.map((element) => [element.expressId, element])))
  return { parts: parts.map((part) => Buffer.from(part).toString('base64')), elements }
}

export default async function McpAppsPreviewPage() {
  const documents = await viewDocuments()
  if (!documents) {
    return (
      <main className="p-8 text-sm">
        The views are not built. Run <code>bun run build:mcp-apps</code> in <code>apps/workspace</code>.
      </main>
    )
  }
  return <McpAppsPreview documents={documents} house={await drawnHouse()} />
}
