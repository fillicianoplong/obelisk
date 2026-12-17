import {
  connectorGeometry,
  shapeContains,
  type DiagramCanvas,
  type DiagramShape,
} from '../diagram/shape-model.js';
import type {
  CanvasBlockBody,
  CanvasConnectorObject,
  CanvasObject,
  CanvasPoint,
  CanvasShapeObject,
  CanvasTextObject,
} from './model.js';

export interface ResolvedCanvasConnector {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  labelX: number;
  labelY: number;
}

export function canvasShapeToDiagram(object: CanvasShapeObject | CanvasTextObject): DiagramShape {
  return {
    id: object.id,
    kind: object.kind === 'text' ? 'text' : object.shape,
    x: object.x,
    y: object.y,
    width: object.width,
    height: object.height,
    text: object.text,
    fill: object.fill,
    stroke: object.kind === 'text' ? object.textColor : object.stroke,
    textColor: object.textColor,
  };
}

export function linkableCanvasShapes(body: CanvasBlockBody): (CanvasShapeObject | CanvasTextObject)[] {
  return body.objects.filter(
    (object): object is CanvasShapeObject | CanvasTextObject => object.kind === 'shape' || object.kind === 'text',
  );
}

function diagramCanvasFromBody(
  body: CanvasBlockBody,
  objects: CanvasObject[],
): DiagramCanvas {
  const shapes = objects
    .filter((object): object is CanvasShapeObject | CanvasTextObject => object.kind === 'shape' || object.kind === 'text')
    .map((object) => canvasShapeToDiagram(object));
  return { width: body.width, height: body.height, shapes, connectors: [] };
}

export function resolveCanvasConnector(
  body: CanvasBlockBody,
  connector: CanvasConnectorObject,
  objects: CanvasObject[] = body.objects,
): ResolvedCanvasConnector {
  if (connector.from !== undefined && connector.to !== undefined) {
    const from = objects.find((entry) => entry.id === connector.from);
    const to = objects.find((entry) => entry.id === connector.to);
    if (
      (from?.kind === 'shape' || from?.kind === 'text')
      && (to?.kind === 'shape' || to?.kind === 'text')
    ) {
      const mini = diagramCanvasFromBody(body, objects);
      const geometry = connectorGeometry(mini, {
        id: connector.id,
        from: connector.from,
        to: connector.to,
        label: connector.label,
        stroke: connector.stroke,
        strokeWidth: connector.strokeWidth,
        arrow: connector.arrow,
      });
      if (geometry !== null) {
        return geometry;
      }
    }
  }
  return {
    x1: connector.x1,
    y1: connector.y1,
    x2: connector.x2,
    y2: connector.y2,
    labelX: (connector.x1 + connector.x2) / 2,
    labelY: (connector.y1 + connector.y2) / 2,
  };
}

export function shapeAtCanvasPoint(
  body: CanvasBlockBody,
  point: CanvasPoint,
  objects: CanvasObject[] = body.objects,
): CanvasShapeObject | CanvasTextObject | null {
  for (let index = objects.length - 1; index >= 0; index -= 1) {
    const object = objects[index];
    if (object?.kind !== 'shape' && object?.kind !== 'text') {
      continue;
    }
    if (shapeContains(canvasShapeToDiagram(object), point)) {
      return object;
    }
  }
  return null;
}

export function autobindCanvasConnector(
  body: CanvasBlockBody,
  connector: CanvasConnectorObject,
): CanvasConnectorObject {
  let from = connector.from;
  let to = connector.to;
  if (from === undefined) {
    from = shapeAtCanvasPoint(body, { x: connector.x1, y: connector.y1 })?.id;
  }
  if (to === undefined) {
    to = shapeAtCanvasPoint(body, { x: connector.x2, y: connector.y2 })?.id;
  }
  if (from !== undefined && to !== undefined && from !== to) {
    const resolved = resolveCanvasConnector(body, {
      ...connector,
      from,
      to,
    });
    return {
      ...connector,
      from,
      to,
      x1: resolved.x1,
      y1: resolved.y1,
      x2: resolved.x2,
      y2: resolved.y2,
    };
  }
  return connector;
}

export function connectCanvasShapes<T extends CanvasBlockBody>(
  body: T,
  fromId: string,
  toId: string,
  options: {
    id: string;
    label?: string;
    stroke: string;
    strokeWidth: number;
    arrow: CanvasConnectorObject['arrow'];
  },
): T {
  const stub: CanvasConnectorObject = {
    kind: 'connector',
    id: options.id,
    from: fromId,
    to: toId,
    x1: 0,
    y1: 0,
    x2: 0,
    y2: 0,
    label: options.label ?? '',
    stroke: options.stroke,
    strokeWidth: options.strokeWidth,
    arrow: options.arrow,
  };
  const resolved = resolveCanvasConnector(body, stub);
  const connector: CanvasConnectorObject = {
    ...stub,
    x1: resolved.x1,
    y1: resolved.y1,
    x2: resolved.x2,
    y2: resolved.y2,
  };
  return { ...body, objects: [...body.objects, connector] };
}

export function reconcileCanvasConnectors<T extends CanvasBlockBody>(
  body: T,
  objects: CanvasObject[] = body.objects,
): T {
  return {
    ...body,
    objects: body.objects.map((object) => {
      if (object.kind !== 'connector') {
        return object;
      }
      const bound = autobindCanvasConnector(body, object);
      const resolved = resolveCanvasConnector(body, bound, objects);
      return {
        ...bound,
        x1: Math.round(resolved.x1),
        y1: Math.round(resolved.y1),
        x2: Math.round(resolved.x2),
        y2: Math.round(resolved.y2),
      };
    }),
  };
}

export function setCanvasConnectorLabel<T extends CanvasBlockBody>(
  body: T,
  id: string,
  label: string,
): T {
  return {
    ...body,
    objects: body.objects.map((object) => (
      object.kind === 'connector' && object.id === id
        ? { ...object, label: label.slice(0, 200) }
        : object
    )),
  };
}