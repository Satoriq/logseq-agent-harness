import type { Point } from './mermaid-svg.ts';
import { connectorPath, SCENE_DEFAULT, SCENE_LIMIT, sceneColor, sceneNumber, sceneOf, shapesById } from './scene.ts';
import type { Scene, SceneConnector, SceneShape, ShapeKind } from './scene.ts';

/** Reads and writes the uncompressed XML of diagrams.net (draw.io): a list of `mxCell` with style strings. */

/** Declarations, processing instructions and entities could reach outside of the text. */
const UNSAFE_XML = /<!DOCTYPE|<!ENTITY|<\?(?!xml\s)/iu;
const HTML_BREAK = /<(?:br|\/p|\/div)\s*\/?>/giu;
const HTML_TAG = /<[^>]*>/gu;
const HTML_ENTITY = /&(amp|lt|gt|quot|nbsp|#39);/gu;
const ENTITY_TEXT: Readonly<Record<string, string>> = {
  ...{ amp: '&', lt: '<', gt: '>', quot: '"', nbsp: ' ' },
  '#39': "'",
};
const TRUE = '1';
const NO_ARROW = 'none';
const TEXT_STYLE = 'text;';
const LARGEST_DEPTH = 16;

type CellStyle = ReadonlyMap<string, string>;

/** `ellipse;whiteSpace=wrap;fillColor=#fff` → names with values; a bare name has the value "1". */
function styleOf(cell: Element): CellStyle {
  const parts = (cell.getAttribute('style') ?? '').split(';').filter(Boolean);
  return new Map(
    parts.map((part) => {
      const separator = part.indexOf('=');
      return separator === -1 ? [part, TRUE] : [part.slice(0, separator), part.slice(separator + 1)];
    }),
  );
}

/** Labels may hold HTML. Only its words are kept, as text. */
function labelOf(cell: Element): string {
  const value = cell.getAttribute('value') ?? cell.parentElement?.getAttribute('label') ?? '';
  return value
    .replace(HTML_BREAK, '\n')
    .replace(HTML_TAG, '')
    .replace(HTML_ENTITY, (_entity, name: string) => ENTITY_TEXT[name] ?? '')
    .trim()
    .slice(0, SCENE_LIMIT.labelChars);
}

/** A cell with data of its own sits in an `<object>` that has the id. */
function idOf(cell: Element): string {
  return cell.getAttribute('id') ?? cell.parentElement?.getAttribute('id') ?? '';
}

type Cells = ReadonlyMap<string, Element>;

/** Places inside a group count from the corner of the group. */
function originOf(cell: Element, cells: Cells, depth = 0): Point {
  const parent = cells.get(cell.getAttribute('parent') ?? '');

  if (!parent || parent === cell || depth > LARGEST_DEPTH || parent.getAttribute('vertex') !== TRUE) {
    return { x: 0, y: 0 };
  }

  const geometry = parent.querySelector('mxGeometry');
  const outer = originOf(parent, cells, depth + 1);
  return {
    x: outer.x + sceneNumber(geometry?.getAttribute('x'), 0),
    y: outer.y + sceneNumber(geometry?.getAttribute('y'), 0),
  };
}

function kindOf(style: CellStyle): ShapeKind {
  if (style.has('text')) return 'text';
  if (style.has('ellipse') || style.get('shape') === 'ellipse') return 'ellipse';

  return style.has('rhombus') || style.get('shape') === 'rhombus' ? 'diamond' : 'rectangle';
}

function shapeFrom(cell: Element, cells: Cells): SceneShape {
  const style = styleOf(cell);
  const geometry = cell.querySelector('mxGeometry');
  const origin = originOf(cell, cells);
  const size = (name: string, fallback: number) => Math.max(1, sceneNumber(geometry?.getAttribute(name), fallback));
  return {
    ...{ id: idOf(cell), kind: kindOf(style), label: labelOf(cell) },
    x: origin.x + sceneNumber(geometry?.getAttribute('x'), 0),
    y: origin.y + sceneNumber(geometry?.getAttribute('y'), 0),
    width: size('width', SCENE_DEFAULT.width),
    height: size('height', SCENE_DEFAULT.height),
    fontSize: sceneNumber(style.get('fontSize'), SCENE_DEFAULT.fontSize),
    stroke: sceneColor(style.get('strokeColor')) ?? SCENE_DEFAULT.stroke,
    fill: sceneColor(style.get('fillColor')),
    isDashed: style.get('dashed') === TRUE,
    isRounded: style.get('rounded') === TRUE,
  };
}

function pointsOf(cell: Element, origin: Point): Point[] {
  const all = Array.from(cell.querySelectorAll('mxPoint')).filter((point) => point.getAttribute('as') !== 'offset');
  const role = (point: Element): string | null => point.getAttribute('as');
  const ordered = [
    ...all.filter((point) => role(point) === 'sourcePoint'),
    ...all.filter((point) => role(point) === null),
    ...all.filter((point) => role(point) === 'targetPoint'),
  ];
  return ordered.map((point) => ({
    x: origin.x + sceneNumber(point.getAttribute('x'), 0),
    y: origin.y + sceneNumber(point.getAttribute('y'), 0),
  }));
}

/** `connectorPath` drops the outer points of joined ends, and here a joined end has none. */
function withPlaceholders(points: Point[], from: string | null, to: string | null): Point[] {
  const unused = { x: 0, y: 0 };
  return [...(from === null ? [] : [unused]), ...points, ...(to === null ? [] : [unused])];
}

function connectorFrom(cell: Element, cells: Cells): SceneConnector {
  const style = styleOf(cell);

  const joined = (name: string): string | null => {
    const id = cell.getAttribute(name);
    return id !== null && cells.has(id) ? id : null;
  };

  const [from, to] = [joined('source'), joined('target')];
  return {
    ...{ id: idOf(cell), from, to, label: labelOf(cell), fill: null },
    points: withPlaceholders(pointsOf(cell, originOf(cell, cells)), from, to),
    stroke: sceneColor(style.get('strokeColor')) ?? SCENE_DEFAULT.stroke,
    isDashed: style.get('dashed') === TRUE,
    hasStartArrow: (style.get('startArrow') ?? NO_ARROW) !== NO_ARROW,
    hasEndArrow: style.get('endArrow') !== NO_ARROW,
  };
}

/** Text on a line can be a small cell inside the line. It becomes the label of that line. */
function withInnerLabels(connector: SceneConnector, vertices: readonly Element[]): SceneConnector {
  if (connector.label !== '') return connector;

  const inner = vertices.find((cell) => cell.getAttribute('parent') === connector.id);
  return inner ? { ...connector, label: labelOf(inner) } : connector;
}

export function readDrawio(source: string): Scene | null {
  if (UNSAFE_XML.test(source)) return null;

  const xml = new DOMParser().parseFromString(source, 'application/xml');
  const all = Array.from(xml.querySelectorAll('mxCell'));
  if (all.length > SCENE_LIMIT.elements) return null;

  const cells = new Map(all.map((cell) => [idOf(cell), cell]));
  const vertices = all.filter((cell) => cell.getAttribute('vertex') === TRUE);
  const edges = all.filter((cell) => cell.getAttribute('edge') === TRUE);
  const edgeIds = new Set(edges.map(idOf));
  return sceneOf(
    vertices
      .filter((cell) => !edgeIds.has(cell.getAttribute('parent') ?? ''))
      .map((cell) => shapeFrom(cell, cells))
      // A group is only a frame for its cells.
      .filter((shape) => !styleOf(cells.get(shape.id) as Element).has('group')),
    edges.map((cell) => withInnerLabels(connectorFrom(cell, cells), vertices)),
  );
}

// ---------- writing ----------

const XML_ESCAPES: Readonly<Record<string, string>> = {
  ...{ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' },
  '\n': '&#10;',
};
const XML_SPECIAL = /[&<>"\n]/gu;
const KIND_STYLE: Readonly<Record<ShapeKind, string>> = {
  rectangle: '',
  ellipse: 'ellipse;',
  diamond: 'rhombus;',
  text: TEXT_STYLE,
};

function escaped(text: string): string {
  return text.replace(XML_SPECIAL, (character) => XML_ESCAPES[character] ?? '');
}

/** diagrams.net shows labels as HTML, so the text is escaped once for that and once for the XML. */
function xmlLabel(label: string): string {
  return escaped(escaped(label).replaceAll('&#10;', '<br>'));
}

function shapeCell(shape: SceneShape): string {
  const { id, kind, label, x, y, width, height, stroke, fill, isDashed, isRounded, fontSize } = shape;
  const strokeColor = kind === 'text' ? NO_ARROW : stroke;
  const style = `${KIND_STYLE[kind]}whiteSpace=wrap;html=1;rounded=${Number(isRounded)};dashed=${Number(isDashed)};strokeColor=${strokeColor};fillColor=${fill ?? NO_ARROW};fontSize=${fontSize};`;
  return `<mxCell id="${escaped(id)}" value="${xmlLabel(label)}" style="${style}" vertex="1" parent="1"><mxGeometry x="${x}" y="${y}" width="${width}" height="${height}" as="geometry"/></mxCell>`;
}

function pointXml({ x, y }: Point, role = ''): string {
  return `<mxPoint x="${x}" y="${y}"${role === '' ? '' : ` as="${role}"`}/>`;
}

function connectorCell(connector: SceneConnector, shapes: ReadonlyMap<string, SceneShape>): string {
  const { id, from, to, label, stroke, isDashed, hasStartArrow, hasEndArrow } = connector;
  const path = connectorPath(connector, shapes);
  const [start, end] = [path[0], path.at(-1)];
  const endAttribute = (name: string, shapeId: string | null) =>
    shapeId !== null && shapes.has(shapeId) ? ` ${name}="${escaped(shapeId)}"` : '';
  const arrow = (isShown: boolean) => (isShown ? 'classic' : NO_ARROW);
  const style = `html=1;dashed=${Number(isDashed)};strokeColor=${stroke};startArrow=${arrow(hasStartArrow)};endArrow=${arrow(hasEndArrow)};`;
  const between = path.slice(1, -1).map((point) => pointXml(point));
  const geometry = [
    ...(start ? [pointXml(start, 'sourcePoint')] : []),
    ...(end ? [pointXml(end, 'targetPoint')] : []),
    ...(between.length === 0 ? [] : [`<Array as="points">${between.join('')}</Array>`]),
  ];
  return `<mxCell id="${escaped(id)}" value="${xmlLabel(label)}" style="${style}" edge="1" parent="1"${endAttribute('source', from)}${endAttribute('target', to)}><mxGeometry relative="1" as="geometry">${geometry.join('')}</mxGeometry></mxCell>`;
}

/** For the clipboard: diagrams.net accepts it as a paste on the canvas, and under Extras, Edit Diagram. */
export function writeDrawio(scene: Scene): string {
  const shapes = shapesById(scene);
  const cells = [
    ...scene.shapes.map(shapeCell),
    ...scene.connectors.map((connector) => connectorCell(connector, shapes)),
  ];
  return `<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/>${cells.join('')}</root></mxGraphModel>`;
}
