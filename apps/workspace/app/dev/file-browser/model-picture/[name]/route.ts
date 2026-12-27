import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { extractIfcModel } from '@/lib/bim/extract'
import { MODEL_PICTURE_TYPE, pictureOfShape } from '@/lib/bim/model-picture-store'
import { bound, meshesOf, shapeParts } from '@/lib/bim/model-shape'

const MODELS: Partial<Record<string, string>> = {
  house: '../../packages/ifc-spatial-py/tests/fixtures/Ifc4_SampleHouse.ifc',
  building: 'tests/fixtures/ifc/sample-building-geometry.ifc',
  stair: '../../packages/ifc-spatial-py/tests/fixtures/stair-three-flight.ifc',
}

export async function GET(_request: Request, { params }: { params: Promise<{ name: string }> }): Promise<Response> {
  const file = MODELS[(await params).name]
  if (process.env.NODE_ENV !== 'development' || !file) return new Response(null, { status: 404 })
  const source = new Uint8Array(await readFile(path.join(process.cwd(), file)))
  const model = await extractIfcModel(source.slice().buffer, file, { elementLimit: 5_000 })
  const parts = shapeParts(await meshesOf(source), new Map(model.elements.map((element) => [element.expressId, element])))
  const picture = await pictureOfShape(bound(parts))
  return picture ? new Response(Buffer.from(picture), { headers: { 'content-type': MODEL_PICTURE_TYPE } }) : new Response(null, { status: 404 })
}
