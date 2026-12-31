import type { ReactNode, RefObject } from 'react'
import { cn } from '@/lib/utils'
import { REPLAY_BLOCK_CLASS } from '@/lib/analytics/posthog-config'

import type { IfcViewerCanvasController } from './use-ifc-viewer-canvas-controller'

export function IfcViewerCanvasView({
  controller,
  pins = null,
  pinLayerRef,
  chrome = null,
}: {
  controller: IfcViewerCanvasController
  pins?: ReactNode
  pinLayerRef?: RefObject<HTMLDivElement | null>
  chrome?: ReactNode
}) {
  const {
    canvasRef,
    className,
    compact,
    dragging,
    endHover,
    handleContextMenu,
    handleDoubleClick,
    handleKeyDown,
    handleKeyUp,
    handleBlur,
    handlePointerCancel,
    handlePointerDown,
    handlePointerMove,
    handlePointerUp,
    hovering,
    keysId,
    marqueeRef,
    measuring,
    walking,
    standing,
    overlayLabelsRef,
    overlaySvgRef,
    t,
    unpictured,
  } = controller
  return (
    <div className={cn('relative', REPLAY_BLOCK_CLASS, className, unpictured && 'opacity-0')}>
      <canvas
        ref={canvasRef}
        className={cn(
          compact ? 'touch-pan-y' : 'touch-none',
          'focus-visible:ring-ring/60 size-full select-none [-webkit-touch-callout:none] focus-visible:ring-2 focus-visible:ring-inset',
          measuring || (walking && !standing)
            ? 'cursor-crosshair'
            : dragging
              ? 'cursor-grabbing'
              : hovering
                ? 'cursor-pointer'
                : 'cursor-grab'
        )}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={(event) => void handlePointerUp(event)}
        onPointerCancel={handlePointerCancel}
        onPointerLeave={endHover}
        onDoubleClick={(event) => void handleDoubleClick(event)}
        onKeyDown={handleKeyDown}
        onKeyUp={handleKeyUp}
        onBlur={handleBlur}
        onContextMenu={handleContextMenu}
        tabIndex={0}
        role="img"
        aria-label={t('viewer.canvasLabel')}
        aria-describedby={keysId}
      />
      <p id={keysId} className="sr-only">
        {t('viewer.keyboardHint')}
      </p>
      <svg
        ref={overlaySvgRef}
        className="pointer-events-none absolute inset-0 size-full overflow-visible"
        aria-hidden="true"
      />
      <div
        ref={overlayLabelsRef}
        className="pointer-events-none absolute inset-0 z-[1] overflow-hidden"
        aria-hidden="true"
      />
      <div
        ref={marqueeRef}
        hidden
        className="border-foreground/70 bg-foreground/5 pointer-events-none absolute border"
        data-testid="model-marquee"
        aria-hidden="true"
      />
      {pins ? (
        <div
          ref={pinLayerRef}
          className="pointer-events-none absolute inset-0 overflow-hidden"
          data-testid="model-pin-layer"
        >
          {pins}
        </div>
      ) : null}
      {chrome}
    </div>
  )
}
