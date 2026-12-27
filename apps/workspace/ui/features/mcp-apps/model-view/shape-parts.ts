import { readShapePart, type ShapePart } from '@/lib/bim/model-shape-wire'
import { callTool, type ToolCaller } from '../host/call-tool'

async function partOf(app: ToolCaller, modelId: string, part: number): Promise<ShapePart> {
  const result = await callTool(app, 'model-view-shape', { modelId, part })
  for (const item of result.content) {
    if (item.type !== 'resource' || !('blob' in item.resource)) continue
    const packed = Uint8Array.from(atob(item.resource.blob), (char) => char.charCodeAt(0))
    const open = new Blob([packed]).stream().pipeThrough(new DecompressionStream('gzip'))
    return readShapePart(new Uint8Array(await new Response(open).arrayBuffer()))
  }
  throw new Error('A part of the building came back without its shapes')
}

/** The building part by part, the largest elements first. Ends early, with what is there, when a later part fails. */
export async function* buildingParts(app: ToolCaller, modelId: string): AsyncGenerator<ShapePart> {
  const first = await partOf(app, modelId, 1)
  yield first
  for (let part = 2; part <= first.parts; part += 1) yield await partOf(app, modelId, part)
}
