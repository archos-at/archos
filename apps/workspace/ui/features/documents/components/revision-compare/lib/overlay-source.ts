import type { CompareAlignment, PageSize, PageSource, RenderHandle } from '../types'
import { alignmentMatrix, commonStage, IDENTITY, type Matrix } from './pages'
import { pageRaster, regionRaster } from './page-source'
import { NEWER_INK, OLDER_INK, openingInks, overlayInks, PAPER, rgbCss, type InkRaster } from './tint'

interface Sheet {
  source: PageSource
  size: PageSize
}

/** A door or window only one revision has, in shares of the newer sheet. */
export interface LoneOpening {
  side: 'older' | 'newer'
  box: { x: number; y: number; w: number; h: number }
}

interface Region {
  x: number
  y: number
  width: number
  height: number
}

/** The part of a sheet, in its own pixels, that lands inside `region` once `matrix` has laid it down; null when none does. */
export function partUnder(region: Region, [a, b, c, d, e, f]: Matrix, sheet: PageSize): Region | null {
  const determinant = a * d - b * c
  if (Math.abs(determinant) < 1e-9) return null
  const corners = [
    [region.x, region.y],
    [region.x + region.width, region.y],
    [region.x, region.y + region.height],
    [region.x + region.width, region.y + region.height],
  ].map(([x, y]) => [(d * (x - e) - c * (y - f)) / determinant, (a * (y - f) - b * (x - e)) / determinant])
  const xs = corners.map(([x]) => Math.min(Math.max(x, 0), sheet.width))
  const ys = corners.map(([, y]) => Math.min(Math.max(y, 0), sheet.height))
  const part = { x: Math.min(...xs), y: Math.min(...ys), width: Math.max(...xs) - Math.min(...xs), height: Math.max(...ys) - Math.min(...ys) }
  return part.width >= 1 && part.height >= 1 ? part : null
}

const release = (canvas: HTMLCanvasElement): void => {
  canvas.width = 0
  canvas.height = 0
}

/** Both revisions as one drawing, read pixel by pixel: blending two tinted sheets could never tell shared ink from changed ink. */
export function overlaySource(
  older: Sheet | null,
  newer: Sheet | null,
  alignment: CompareAlignment | null | undefined,
  lone: readonly LoneOpening[] = [],
  inks: (older: Uint8ClampedArray, newer: Uint8ClampedArray, raster: InkRaster) => void = overlayInks,
): PageSource {
  const both = commonStage([older, newer].filter((sheet): sheet is Sheet => sheet !== null).map(({ size }) => size)) ?? { width: 0, height: 0 }
  return {
    pageCount: Math.max(older?.source.pageCount ?? 0, newer?.source.pageCount ?? 0),
    pageSize: async () => both,
    render: (page, canvas, { scale, pixelRatio, region }): RenderHandle => {
      const whole = { x: 0, y: 0, width: both.width * scale, height: both.height * scale }
      const view = region ?? whole
      const raster = region ? regionRaster(region, pixelRatio) : pageRaster(both, scale, pixelRatio)
      const running: RenderHandle[] = []
      let cancelled = false
      const layDown = async (sheet: Sheet | null, matrix: Matrix): Promise<ImageData | null> => {
        const ground = document.createElement('canvas')
        ground.width = raster.width
        ground.height = raster.height
        const context = ground.getContext('2d')
        if (!context) return null
        context.fillStyle = rgbCss(PAPER)
        context.fillRect(0, 0, ground.width, ground.height)
        const size = sheet && { width: sheet.size.width * scale, height: sheet.size.height * scale }
        const part = size && partUnder(view, matrix, size)
        if (sheet && part) {
          const drawn = document.createElement('canvas')
          const render = sheet.source.render(page, drawn, { scale, pixelRatio: raster.ratio, region: part })
          running.push(render)
          await render.promise
          if (!cancelled && drawn.width > 0) {
            const [a, b, c, d, e, f] = matrix
            context.scale(ground.width / view.width, ground.height / view.height)
            context.translate(-view.x, -view.y)
            context.transform(a, b, c, d, e, f)
            context.drawImage(drawn, part.x, part.y, part.width, part.height)
          }
          release(drawn)
        }
        const pixels = cancelled ? null : context.getImageData(0, 0, ground.width, ground.height)
        release(ground)
        return pixels
      }
      const onNewer =
        older && newer
          ? alignmentMatrix(
              alignment,
              { width: older.size.width * scale, height: older.size.height * scale },
              { width: newer.size.width * scale, height: newer.size.height * scale },
            )
          : null
      const promise = Promise.all([layDown(older, onNewer ?? IDENTITY), layDown(newer, IDENTITY)]).then(([before, after]) => {
        if (cancelled || !before || !after) return
        const drawn = lone.length > 0 ? after.data.slice() : null
        inks(before.data, after.data, { width: raster.width, height: raster.height, perUnit: scale * (raster.width / view.width) })
        const sheet = newer ?? older
        if (drawn && sheet) {
          const across = (share: number) => ((share * sheet.size.width * scale - view.x) * raster.width) / view.width
          const down = (share: number) => ((share * sheet.size.height * scale - view.y) * raster.height) / view.height
          const areas = lone.map(({ side, box }) => ({ left: across(box.x), top: down(box.y), right: across(box.x + box.w), bottom: down(box.y + box.h), ink: side === 'older' ? OLDER_INK : NEWER_INK }))
          openingInks(before.data, drawn, after.data, raster.width, areas)
        }
        canvas.width = raster.width
        canvas.height = raster.height
        canvas.getContext('2d')?.putImageData(after, 0, 0)
      })
      return {
        promise,
        cancel: () => {
          cancelled = true
          for (const render of running) render.cancel()
        },
      }
    },
    destroy: () => {},
  }
}
