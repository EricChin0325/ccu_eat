import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import zlib from 'node:zlib';
import {
  CampusRoutingOverlaySchema,
  CompactRoadGraphSchema,
} from '../src/features/routing/schema.ts';
import {
  EDGE_FLAG,
  METERS_PER_DEG_LAT,
  ROAD_TIER,
  getMetersPerDegLng,
} from '../src/features/routing/constants.ts';
import type { CampusRoutingOverlay, CompactRoadGraphData } from '../src/features/routing/types.ts';

export interface OsmNode {
  id: string;
  lat: number;
  lon: number;
  tags: Record<string, string>;
}

export interface OsmWay {
  id: string;
  nds: string[];
  tags: Record<string, string>;
}

export interface OsmRestriction {
  id: string;
  members: Array<{ type: string; ref: string; role: string }>;
  tags: Record<string, string>;
}

export interface OsmExtract {
  fetchedAt: string;
  source: string;
  license: string;
  bbox: { west: number; south: number; east: number; north: number };
  nodes: OsmNode[];
  ways: OsmWay[];
  restrictions: OsmRestriction[];
}

const ROOT = process.cwd();
const EXTRACT_PATH = path.join(ROOT, 'data/routing/osm-highway-extract.json');
const OVERLAY_PATH = path.join(ROOT, 'data/campus-routing-overlay.json');
const OUTPUT_PATH = path.join(ROOT, 'public/routing/ccu-road-graph.v1.json');

const EXCLUDED_HIGHWAYS = new Set([
  'proposed',
  'construction',
  'abandoned',
  'razed',
  'motorway',
  'motorway_link',
  'trunk',
  'trunk_link',
  'platform',
  'corridor',
  'elevator',
]);

function parseXmlAttrs(attrText: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  for (const m of attrText.matchAll(/([A-Za-z0-9_:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) {
    attrs[m[1]!] = m[2] ?? m[3] ?? '';
  }
  return attrs;
}

function parseXmlTags(innerXml: string): Record<string, string> {
  const tags: Record<string, string> = {};
  for (const m of innerXml.matchAll(/<tag\s+([^>]+?)\/?\s*>/g)) {
    const attrs = parseXmlAttrs(m[1]!);
    if (attrs.k !== undefined && attrs.v !== undefined) {
      tags[attrs.k] = attrs.v;
    }
  }
  return tags;
}

function haversineMeters(a: [number, number], b: [number, number]): number {
  const R = 6_371_000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b[1] - a[1]);
  const dLng = toRad(b[0] - a[0]);
  const x =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a[1])) * Math.cos(toRad(b[1])) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
}

function pointInPolygon(pt: [number, number], poly: readonly [number, number][]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i]![0];
    const yi = poly[i]![1];
    const xj = poly[j]![0];
    const yj = poly[j]![1];
    const intersect =
      yi > pt[1] !== yj > pt[1] && pt[0] < ((xj - xi) * (pt[1] - yi)) / (yj - yi) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function nodePermitsMode(node: OsmNode, mode: 'walking' | 'ebike' | 'scooter'): boolean {
  const t = node.tags ?? {};
  if (t.locked === 'yes') return false;

  if (t.access === 'no' || t.access === 'private') {
    if (mode === 'walking' && (t.foot === 'yes' || t.foot === 'designated')) return true;
    if (mode === 'ebike' && (t.bicycle === 'yes' || t.bicycle === 'designated')) return true;
    if (mode === 'scooter' && (t.motorcycle === 'yes' || t.motor_vehicle === 'yes')) return true;
    return false;
  }

  if (t.barrier) {
    if (mode === 'walking') return t.foot !== 'no';
    if (mode === 'ebike') return t.bicycle !== 'no';
    if (mode === 'scooter') {
      if (['bollard', 'cycle_barrier', 'kissing_gate', 'stile', 'turnstile'].includes(t.barrier)) {
        return false;
      }
      if (t.motorcycle === 'no' || t.motor_vehicle === 'no') return false;
      if (t.barrier === 'gate' && t.motorcycle !== 'yes' && t.motor_vehicle !== 'yes') {
        return false;
      }
    }
  }

  return true;
}

function getRoadTier(hw: string): number {
  switch (hw) {
    case 'primary':
    case 'primary_link':
      return ROAD_TIER.PRIMARY;
    case 'secondary':
    case 'secondary_link':
      return ROAD_TIER.SECONDARY;
    case 'tertiary':
    case 'tertiary_link':
      return ROAD_TIER.TERTIARY;
    case 'unclassified':
    case 'track':
      return ROAD_TIER.UNCLASSIFIED_MINOR;
    case 'residential':
    case 'service':
      return ROAD_TIER.RESIDENTIAL_SERVICE;
    case 'living_street':
      return ROAD_TIER.LIVING_STREET;
    case 'cycleway':
      return ROAD_TIER.CYCLEWAY;
    case 'pedestrian':
      return ROAD_TIER.PEDESTRIAN;
    case 'steps':
      return ROAD_TIER.STEPS;
    default:
      return ROAD_TIER.FOOTWAY_PATH;
  }
}

async function fetchOsmExtract(bbox: {
  west: number;
  south: number;
  east: number;
  north: number;
}): Promise<OsmExtract> {
  const lonCols = 4;
  const latRows = 2;
  const lonStep = (bbox.east - bbox.west) / lonCols;
  const latStep = (bbox.north - bbox.south) / latRows;

  const nodes = new Map<string, OsmNode>();
  const ways = new Map<string, OsmWay>();
  const restrictions = new Map<string, OsmRestriction>();

  for (let ix = 0; ix < lonCols; ix++) {
    for (let iy = 0; iy < latRows; iy++) {
      const w = Number((bbox.west + ix * lonStep).toFixed(4));
      const e = Number((bbox.west + (ix + 1) * lonStep).toFixed(4));
      const s = Number((bbox.south + iy * latStep).toFixed(4));
      const n = Number((bbox.south + (iy + 1) * latStep).toFixed(4));
      const url = `https://api.openstreetmap.org/api/0.6/map?bbox=${w},${s},${e},${n}`;
      console.log(`Fetching OSM tile ${url}...`);
      const res = await fetch(url, {
        headers: {
          'User-Agent': 'CCU-Eats-RoutingExtractor/1.0 (https://github.com/EricChin0325/ccu_eat)',
        },
      });
      if (!res.ok) {
        throw new Error(`Failed to fetch OSM tile ${url}: HTTP ${res.status}`);
      }
      const xml = await res.text();
      for (const m of xml.matchAll(/<node\s+([^>]+?)(?:\/>|>([\s\S]*?)<\/node>)/g)) {
        const attrs = parseXmlAttrs(m[1]!);
        const id = attrs.id;
        if (!id || nodes.has(id)) continue;
        const lat = Number(attrs.lat);
        const lon = Number(attrs.lon);
        const tags = m[2] ? parseXmlTags(m[2]) : {};
        nodes.set(id, { id, lat, lon, tags });
      }
      for (const m of xml.matchAll(/<way\s+([^>]+?)>([\s\S]*?)<\/way>/g)) {
        const attrs = parseXmlAttrs(m[1]!);
        const id = attrs.id;
        if (!id || ways.has(id)) continue;
        const nds = [...m[2]!.matchAll(/<nd\s+([^>]+?)\/?\s*>/g)]
          .map((x) => parseXmlAttrs(x[1]!).ref)
          .filter((ref): ref is string => Boolean(ref));
        const tags = parseXmlTags(m[2]!);
        if (tags.highway) {
          ways.set(id, { id, nds, tags });
        }
      }
      for (const m of xml.matchAll(/<relation\s+([^>]+?)>([\s\S]*?)<\/relation>/g)) {
        const attrs = parseXmlAttrs(m[1]!);
        const id = attrs.id;
        if (!id || restrictions.has(id)) continue;
        const members = [...m[2]!.matchAll(/<member\s+([^>]+?)\/?\s*>/g)]
          .map((x) => parseXmlAttrs(x[1]!))
          .filter((a) => Boolean(a.type && a.ref))
          .map((a) => ({ type: a.type!, ref: a.ref!, role: a.role ?? '' }));
        const tags = parseXmlTags(m[2]!);
        const hasRestrictionTag =
          tags.type === 'restriction' ||
          Object.keys(tags).some((k) => k === 'restriction' || k.startsWith('restriction:'));
        if (hasRestrictionTag) {
          restrictions.set(id, { id, members, tags });
        }
      }
    }
  }

  const needed = new Set<string>();
  for (const w of ways.values()) {
    for (const id of w.nds) needed.add(id);
  }

  return {
    fetchedAt: new Date().toISOString(),
    source: 'OpenStreetMap v0.6 Map API (https://api.openstreetmap.org/api/0.6/map)',
    license: 'ODbL (OpenStreetMap contributors)',
    bbox,
    nodes: [...nodes.values()].filter((n) => needed.has(n.id) || Boolean(n.tags.barrier)),
    ways: [...ways.values()],
    restrictions: [...restrictions.values()],
  };
}

const SUPPORTED_NO_TURNS = new Set([
  'no_left_turn',
  'no_right_turn',
  'no_straight_on',
  'no_u_turn',
  'no_entry',
  'no_turn',
]);
const SUPPORTED_ONLY_TURNS = new Set([
  'only_left_turn',
  'only_right_turn',
  'only_straight_on',
  'only_u_turn',
]);

function parseRestrictionKind(
  typeTag: string,
): { kind: 'no_turn' | 'only_turn'; isUturn: boolean } | null {
  const normalized = typeTag.trim().toLowerCase();
  if (SUPPORTED_NO_TURNS.has(normalized)) {
    return { kind: 'no_turn', isUturn: normalized === 'no_u_turn' };
  }
  if (SUPPORTED_ONLY_TURNS.has(normalized)) {
    return { kind: 'only_turn', isUturn: normalized === 'only_u_turn' };
  }
  return null;
}

interface ResolvedModeDirective {
  mode: 'ebike' | 'scooter';
  typeTag: string;
  kind: 'no_turn' | 'only_turn';
  isUturn: boolean;
}

function resolveRestrictionDirectives(tags: Record<string, string>): {
  directives: ResolvedModeDirective[];
  unsupportedReason: 'unsupported_conditional' | 'unrecognized_type' | 'not_applicable' | null;
} {
  if (
    tags['restriction:conditional'] ||
    tags['restriction:motorcycle:conditional'] ||
    tags['restriction:bicycle:conditional'] ||
    tags.hour_on ||
    tags.day_on ||
    tags.date_on
  ) {
    return { directives: [], unsupportedReason: 'unsupported_conditional' };
  }

  const exceptTokens = new Set(
    (tags.except ?? '')
      .split(';')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean),
  );

  const baseTag = tags.restriction ?? tags['restriction:vehicle'] ?? null;

  // Evaluate scooter applicability independently
  let scooterTag: string | null = null;
  if (tags['restriction:motorcycle'] !== undefined) {
    scooterTag = tags['restriction:motorcycle'] === 'none' ? null : tags['restriction:motorcycle'];
  } else if (tags['restriction:motor_vehicle'] !== undefined) {
    scooterTag =
      tags['restriction:motor_vehicle'] === 'none' ? null : tags['restriction:motor_vehicle'];
  } else if (
    baseTag &&
    !exceptTokens.has('motorcycle') &&
    !exceptTokens.has('motorcycles') &&
    !exceptTokens.has('motor_vehicle')
  ) {
    scooterTag = baseTag;
  }

  // Evaluate ebike applicability independently (never shadowed by restriction:motorcycle!)
  let ebikeTag: string | null = null;
  if (tags['restriction:bicycle'] !== undefined) {
    ebikeTag = tags['restriction:bicycle'] === 'none' ? null : tags['restriction:bicycle'];
  } else if (tags['restriction:moped'] !== undefined) {
    ebikeTag = tags['restriction:moped'] === 'none' ? null : tags['restriction:moped'];
  } else if (baseTag && !exceptTokens.has('bicycle') && !exceptTokens.has('bicycles')) {
    ebikeTag = baseTag;
  }

  const directives: ResolvedModeDirective[] = [];
  let hadUnrecognized = false;

  for (const [mode, rawTag] of [
    ['ebike', ebikeTag],
    ['scooter', scooterTag],
  ] as const) {
    if (!rawTag) continue;
    const parsed = parseRestrictionKind(rawTag);
    if (!parsed) {
      hadUnrecognized = true;
      continue;
    }
    directives.push({ mode, typeTag: rawTag, kind: parsed.kind, isUturn: parsed.isUturn });
  }

  if (directives.length === 0) {
    return {
      directives,
      unsupportedReason: hadUnrecognized ? 'unrecognized_type' : 'not_applicable',
    };
  }
  return { directives, unsupportedReason: null };
}

export function compileRoadGraph(
  extract: OsmExtract,
  overlay: CampusRoutingOverlay,
): CompactRoadGraphData {
  const osmNodeMap = new Map(extract.nodes.map((n) => [n.id, n]));
  const origin: [number, number] = [
    overlay.serviceArea.campusCenter.lng,
    overlay.serviceArea.campusCenter.lat,
  ];
  const kx = getMetersPerDegLng(origin[1]);
  const ky = METERS_PER_DEG_LAT;
  const campusPoly = overlay.campusInteriorPolygon;

  const compactNodeIdxByOsmId = new Map<string, number>();
  const nodesFlat: number[] = [];

  function getCompactNodeIdx(osmNode: OsmNode): number {
    const existing = compactNodeIdxByOsmId.get(osmNode.id);
    if (existing !== undefined) return existing;
    const idx = nodesFlat.length / 2;
    const xDm = Math.round((osmNode.lon - origin[0]) * kx * 10);
    const yDm = Math.round((osmNode.lat - origin[1]) * ky * 10);
    nodesFlat.push(xDm, yDm);
    compactNodeIdxByOsmId.set(osmNode.id, idx);
    return idx;
  }

  const edges: Array<[number, number, number, number, number]> = [];
  const wayEdgesByWayId = new Map<string, Array<{ edgeIdx: number; u: number; v: number }>>();

  for (const w of extract.ways) {
    const t = w.tags;
    const hw = t.highway;
    if (!hw || EXCLUDED_HIGHWAYS.has(hw)) continue;

    const isPrivateOrNo = t.access === 'no' || t.access === 'private';
    const tier = getRoadTier(hw);
    const isFootOnlyHw = ['footway', 'pedestrian', 'steps', 'path', 'cycleway', 'track'].includes(
      hw,
    );

    const waySegments: Array<{ edgeIdx: number; u: number; v: number }> = [];

    for (let i = 0; i < w.nds.length - 1; i++) {
      const id1 = w.nds[i]!;
      const id2 = w.nds[i + 1]!;
      const n1 = osmNodeMap.get(id1);
      const n2 = osmNodeMap.get(id2);
      if (!n1 || !n2 || id1 === id2) continue;

      const distM = haversineMeters([n1.lon, n1.lat], [n2.lon, n2.lat]);
      const distDm = Math.max(1, Math.round(distM * 10));
      const mid: [number, number] = [(n1.lon + n2.lon) / 2, (n1.lat + n2.lat) / 2];
      const inCampus = pointInPolygon(mid, campusPoly);

      let flags = 0;
      if (inCampus) flags |= EDGE_FLAG.IS_CAMPUS;
      if (hw === 'steps') flags |= EDGE_FLAG.IS_STAIRS;
      if (isPrivateOrNo) flags |= EDGE_FLAG.IS_PRIVATE_OR_BLOCKED;

      // 1. Walking legality
      const walkWayOk =
        t.foot !== 'no' && (!isPrivateOrNo || t.foot === 'yes' || t.foot === 'designated');
      if (walkWayOk && nodePermitsMode(n1, 'walking') && nodePermitsMode(n2, 'walking')) {
        flags |= EDGE_FLAG.WALK_FWD | EDGE_FLAG.WALK_BWD;
      }

      // 2. E-bike legality (conservative: covers both e-assist and micro e-two-wheeler)
      const ebikeAccessOk =
        hw !== 'steps' &&
        t.bicycle !== 'no' &&
        (!isPrivateOrNo || t.bicycle === 'yes' || t.bicycle === 'designated');

      if (ebikeAccessOk && nodePermitsMode(n1, 'ebike') && nodePermitsMode(n2, 'ebike')) {
        const isDismountRequired =
          hw === 'footway' ||
          hw === 'pedestrian' ||
          hw === 'path' ||
          t.surface === 'bricks' ||
          (inCampus && t.motor_vehicle === 'no');

        if (isDismountRequired) {
          flags |=
            EDGE_FLAG.EBIKE_DISMOUNT_FWD | EDGE_FLAG.EBIKE_DISMOUNT_BWD | EDGE_FLAG.IS_DISMOUNT;
        } else {
          // Riding on road / slow lane / cycleway: strictly forbid illegal reverse direction
          const onewayFwd =
            (t.oneway === 'yes' || t.junction === 'roundabout') && t['oneway:bicycle'] !== 'no';
          const onewayBwd = t.oneway === '-1' && t['oneway:bicycle'] !== 'no';
          if (!onewayBwd) flags |= EDGE_FLAG.EBIKE_RIDE_FWD;
          if (!onewayFwd) flags |= EDGE_FLAG.EBIKE_RIDE_BWD;
        }
      }

      // 3. Scooter legality (forbidden on footpaths/steps/cycleways/tracks, and strictly forbidden inside CCU campus interior)
      const scooterWayOk =
        !isFootOnlyHw &&
        !inCampus &&
        t.motorcycle !== 'no' &&
        t.motor_vehicle !== 'no' &&
        (!isPrivateOrNo || t.motorcycle === 'yes' || t.motor_vehicle === 'yes');

      if (scooterWayOk && nodePermitsMode(n1, 'scooter') && nodePermitsMode(n2, 'scooter')) {
        const onewayFwd = t.oneway === 'yes' || t.junction === 'roundabout';
        const onewayBwd = t.oneway === '-1';
        if (!onewayBwd) flags |= EDGE_FLAG.SCOOTER_FWD;
        if (!onewayFwd) flags |= EDGE_FLAG.SCOOTER_BWD;
      }

      const modeMask =
        EDGE_FLAG.WALK_FWD |
        EDGE_FLAG.WALK_BWD |
        EDGE_FLAG.EBIKE_RIDE_FWD |
        EDGE_FLAG.EBIKE_RIDE_BWD |
        EDGE_FLAG.EBIKE_DISMOUNT_FWD |
        EDGE_FLAG.EBIKE_DISMOUNT_BWD |
        EDGE_FLAG.SCOOTER_FWD |
        EDGE_FLAG.SCOOTER_BWD;

      // Retain private/blocked segments with IS_PRIVATE_OR_BLOCKED so snapping detects private territory cleanly
      if ((flags & modeMask) === 0 && !(flags & EDGE_FLAG.IS_PRIVATE_OR_BLOCKED)) continue;

      const u = getCompactNodeIdx(n1);
      const v = getCompactNodeIdx(n2);
      if (u === v) continue;
      const edgeIdx = edges.length;
      edges.push([u, v, distDm, flags, tier]);
      waySegments.push({ edgeIdx, u, v });
    }

    if (waySegments.length > 0) {
      wayEdgesByWayId.set(w.id, waySegments);
    }
  }

  // Parse all complete turn restrictions (from way -> via node -> to way) with mode applicability
  const restrictions: NonNullable<CompactRoadGraphData['restrictions']> = [];
  const skippedIds: string[] = [];
  const skippedReasons = {
    missingMembers: 0,
    unsupportedViaWay: 0,
    unsupportedConditional: 0,
    unrecognizedType: 0,
    notApplicableMode: 0,
    noAdjacentGraphEdge: 0,
  };

  for (const rel of extract.restrictions) {
    const { directives, unsupportedReason } = resolveRestrictionDirectives(rel.tags);
    if (directives.length === 0) {
      skippedIds.push(rel.id);
      if (unsupportedReason === 'unsupported_conditional')
        skippedReasons.unsupportedConditional += 1;
      else if (unsupportedReason === 'unrecognized_type') skippedReasons.unrecognizedType += 1;
      else skippedReasons.notApplicableMode += 1;
      continue;
    }

    const fromWayRefs = rel.members
      .filter((m) => m.role === 'from' && m.type === 'way')
      .map((m) => m.ref);
    const toWayRefs = rel.members
      .filter((m) => m.role === 'to' && m.type === 'way')
      .map((m) => m.ref);
    const viaNodeRef = rel.members.find((m) => m.role === 'via' && m.type === 'node')?.ref;
    const hasViaWay = rel.members.some((m) => m.role === 'via' && m.type === 'way');

    if (hasViaWay && !viaNodeRef) {
      skippedIds.push(rel.id);
      skippedReasons.unsupportedViaWay += 1;
      continue;
    }
    if (fromWayRefs.length === 0 || toWayRefs.length === 0 || !viaNodeRef) {
      skippedIds.push(rel.id);
      skippedReasons.missingMembers += 1;
      continue;
    }

    const viaIdx = compactNodeIdxByOsmId.get(viaNodeRef);
    if (viaIdx === undefined) {
      skippedIds.push(rel.id);
      skippedReasons.noAdjacentGraphEdge += 1;
      continue;
    }

    // Group directives sharing identical (kind, isUturn) cleanly
    const groupedBySemantics = new Map<
      string,
      { kind: 'no_turn' | 'only_turn'; isUturn: boolean; modes: Array<'ebike' | 'scooter'> }
    >();
    for (const d of directives) {
      const key = `${d.kind}:${d.isUturn ? '1' : '0'}`;
      let entry = groupedBySemantics.get(key);
      if (!entry) {
        entry = { kind: d.kind, isUturn: d.isUturn, modes: [] };
        groupedBySemantics.set(key, entry);
      }
      if (!entry.modes.includes(d.mode)) {
        entry.modes.push(d.mode);
      }
    }

    let matchedAny = false;
    for (const group of groupedBySemantics.values()) {
      for (const fromWayRef of fromWayRefs) {
        const fromSegs = wayEdgesByWayId.get(fromWayRef);
        if (!fromSegs) continue;
        for (const fromSeg of fromSegs) {
          if (fromSeg.u !== viaIdx && fromSeg.v !== viaIdx) continue;
          const fromNode = fromSeg.u === viaIdx ? fromSeg.v : fromSeg.u;

          for (const toWayRef of toWayRefs) {
            const toSegs = wayEdgesByWayId.get(toWayRef);
            if (!toSegs) continue;
            for (const toSeg of toSegs) {
              if (toSeg.u !== viaIdx && toSeg.v !== viaIdx) continue;
              // On a single bidirectional way (from === to), U-turn rules forbid reversing
              // onto the same segment back to fromNode — never continuing straight through `via`.
              if (group.isUturn && fromWayRef === toWayRef && fromSeg.edgeIdx !== toSeg.edgeIdx) {
                continue;
              }
              const toNode = toSeg.u === viaIdx ? toSeg.v : toSeg.u;
              restrictions.push({
                viaNode: viaIdx,
                fromNode,
                toNode,
                kind: group.kind,
                fromEdgeIdx: fromSeg.edgeIdx,
                toEdgeIdx: toSeg.edgeIdx,
                appliesToModes: group.modes,
              });
              matchedAny = true;
            }
          }
        }
      }
    }

    if (!matchedAny) {
      skippedIds.push(rel.id);
      skippedReasons.noAdjacentGraphEdge += 1;
    }
  }

  const graph: CompactRoadGraphData = {
    metadata: {
      version: '1.0.0',
      generatedAt: new Date().toISOString(),
      osmSourceNote: 'Compiled from OpenStreetMap raw highway, barrier & restriction extract',
      osmTimestampRange: extract.fetchedAt,
      license: 'ODbL (OpenStreetMap contributors)',
      attribution: '© OpenStreetMap contributors (ODbL)',
      bbox: extract.bbox,
      origin,
      coordScaleMeters: 0.1,
      nodeCount: nodesFlat.length / 2,
      edgeCount: edges.length,
      restrictionDiagnostics: {
        rawRelationCount: extract.restrictions.length,
        validCompiledCount: restrictions.length,
        skippedReasons,
        note:
          skippedIds.length > 0
            ? `Skipped ${skippedIds.length} incomplete/unsupported OSM restriction relation(s): ${skippedIds.join(', ')}`
            : 'All extracted OSM turn restrictions compiled cleanly.',
      },
    },
    nodes: nodesFlat,
    edges,
    ...(restrictions.length > 0 ? { restrictions } : {}),
  };

  return CompactRoadGraphSchema.parse(graph);
}

async function main() {
  const shouldFetch = process.argv.includes('--fetch');
  const overlayRaw = JSON.parse(fs.readFileSync(OVERLAY_PATH, 'utf8'));
  const overlay = CampusRoutingOverlaySchema.parse(overlayRaw);

  let extract: OsmExtract;
  if (shouldFetch || !fs.existsSync(EXTRACT_PATH)) {
    extract = await fetchOsmExtract(overlay.serviceArea.bbox);
    fs.mkdirSync(path.dirname(EXTRACT_PATH), { recursive: true });
    fs.writeFileSync(EXTRACT_PATH, JSON.stringify(extract));
    console.log(`Updated raw OSM extract: ${EXTRACT_PATH}`);
  } else {
    extract = JSON.parse(fs.readFileSync(EXTRACT_PATH, 'utf8')) as OsmExtract;
  }

  const graph = compileRoadGraph(extract, overlay);
  fs.mkdirSync(path.dirname(OUTPUT_PATH), { recursive: true });
  const serialized = JSON.stringify(graph);
  fs.writeFileSync(OUTPUT_PATH, serialized);

  const gzipBytes = zlib.gzipSync(serialized).length;
  const brotliBytes = zlib.brotliCompressSync(serialized).length;
  console.log(
    `Compiled ${OUTPUT_PATH}: ${graph.metadata.nodeCount} nodes, ${graph.metadata.edgeCount} segments | restrictions=${graph.restrictions?.length ?? 0}/${graph.metadata.restrictionDiagnostics?.rawRelationCount ?? 0} | raw=${(serialized.length / 1024).toFixed(1)} KB | gzip=${(gzipBytes / 1024).toFixed(1)} KB | brotli=${(brotliBytes / 1024).toFixed(1)} KB`,
  );
}

const isEntrypoint =
  typeof process !== 'undefined' &&
  process.argv[1] &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isEntrypoint) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
