'use client'

import { useRef, type JSX } from 'react'

import {
  useIfcViewerCanvasController,
  type IfcViewerCanvasProps,
} from './use-ifc-viewer-canvas-controller'
import { IfcViewerCanvasView } from './ifc-viewer-canvas-view'
import { useViewpointBridge } from './use-viewpoint-bridge'
import { ViewCube } from './view-cube'
import { WalkMap } from './walk-map'
import { PlanScaleBar } from './plan-scale-bar'
import { PlanNorthArrow } from './plan-north-arrow'
import { PlanAxes } from './plan-axes'
import { PlanRooms } from './plan-rooms'
import { PlanDoors } from './plan-doors'
import { ElevationMarks } from './elevation-marks'
import { usePlanExport } from '../hooks/use-plan-export'
import { usePlanDoorSwings } from '../hooks/use-plan-door-swings'
export type { IfcViewerCanvasProps, IfcViewerStatus } from './use-ifc-viewer-canvas-controller'

export function IfcViewerCanvas({ bridge, onCubeView, levels = [], rooms = [], planExport, ...props }: IfcViewerCanvasProps): JSX.Element {
  const controller = useIfcViewerCanvasController(props)
  const planCut = props.planar ? (props.section?.atMetres ?? null) : null
  usePlanExport({
    rendererRef: controller.rendererRef,
    openingsRef: controller.openingsRef,
    request: planExport,
    cut: props.planar || props.section?.axis ? (props.section ?? null) : null,
    hidden: props.hiddenExpressIds,
    isolated: props.section?.axis ? props.isolatedExpressIds : props.isolatedByPersonExpressIds,
    rooms,
    elements: props.elements,
  })
  const doorSwings = usePlanDoorSwings({
    rendererRef: controller.rendererRef,
    openingsRef: controller.openingsRef,
    ready: controller.ready,
    cutMetres: planCut,
    hidden: props.hiddenExpressIds,
    isolated: props.isolatedExpressIds,
  })
  const pinLayerRef = useRef<HTMLDivElement | null>(null)
  useViewpointBridge(controller, bridge, pinLayerRef)
  return (
    <IfcViewerCanvasView
      controller={controller}
      pins={bridge?.pinNodes}
      pinLayerRef={pinLayerRef}
      chrome={
        props.planar ? (
          <>
            <PlanRooms
              canvasRef={controller.canvasRef}
              rendererRef={controller.rendererRef}
              rooms={rooms}
              elements={props.elements}
              cutMetres={props.section?.atMetres ?? null}
              hidden={props.hiddenExpressIds}
              obstacles={doorSwings}
              selectedId={props.selectedExpressId}
              onSelect={props.measuring ? undefined : props.onSelect}
            />
            <PlanDoors canvasRef={controller.canvasRef} lines={doorSwings} cutMetres={planCut} />
            <PlanAxes canvasRef={controller.canvasRef} axes={controller.axes} />
            <PlanScaleBar canvasRef={controller.canvasRef} />
            <PlanNorthArrow canvasRef={controller.canvasRef} trueNorth={controller.trueNorth} />
          </>
        ) : (
          <>
            {props.walking ? null : <PlanAxes canvasRef={controller.canvasRef} axes={controller.axes} raycastAt={controller.raycastAt} bubblesOnly />}
            {props.orthographic && !props.walking ? (
              <ElevationMarks canvasRef={controller.canvasRef} rendererRef={controller.rendererRef} levels={levels} axes={controller.axes} />
            ) : null}
            {props.walking && controller.standing && !props.compact ? (
              <WalkMap
                canvasRef={controller.canvasRef}
                rendererRef={controller.rendererRef}
                openingsRef={controller.openingsRef}
                hidden={props.hiddenExpressIds}
                onStand={controller.standAtPlan}
              />
            ) : onCubeView && !props.compact ? (
              <ViewCube canvasRef={controller.canvasRef} onView={onCubeView} />
            ) : null}
          </>
        )
      }
    />
  )
}

export default IfcViewerCanvas
