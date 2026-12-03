import { safeLocalGet, safeLocalSet } from './safeStorage';
import { distanceMeters } from './zones';

export interface StreetNode {
  id: string;
  lat: number;
  lng: number;
}

export interface StreetNeighbor {
  to: string;
  distM: number;
}

export interface StreetGraph {
  centerLat: number;
  centerLng: number;
  radiusM: number;
  nodes: Record<string, StreetNode>;
  adj: Record<string, StreetNeighbor[]>;
  nodeIds: string[];
  isSynthetic?: boolean;
}

export interface RawStreetWay {
  id: string;
  points: Array<{ id?: string; lat: number; lng: number }>;
}

interface OverpassElement {
  type: 'node' | 'way' | 'relation';
  id: number;
  lat?: number;
  lon?: number;
  nodes?: number[];
}

const OVERPASS_ENDPOINTS = [
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
];

const STREET_CACHE_KEY = 'baliza_street_graph_cache_v1';
const graphCache = new Map<string, StreetGraph>();
const inflightQueries = new Map<string, Promise<StreetGraph | null>>();

function getCacheKey(lat: number, lng: number, radiusM: number): string {
  const bucketR = Math.max(400, Math.round(radiusM / 200) * 200);
  return `${lat.toFixed(3)}:${lng.toFixed(3)}:${bucketR}`;
}

interface CachedStreetEntry {
  key: string;
  savedAt: number;
  centerLat: number;
  centerLng: number;
  radiusM: number;
  ways: Array<Array<[number, number]>>;
}

function readPersistentStreetGraph(key: string): StreetGraph | null {
  try {
    const raw = safeLocalGet(STREET_CACHE_KEY);
    if (!raw) return null;
    const entries = JSON.parse(raw) as CachedStreetEntry[];
    if (!Array.isArray(entries)) return null;
    const hit = entries.find((e) => e.key === key);
    if (!hit || !Array.isArray(hit.ways) || hit.ways.length === 0) return null;
    const rawWays: RawStreetWay[] = hit.ways.map((pts, idx) => ({
      id: `cached_${idx}`,
      points: pts.map(([lat, lng]) => ({ lat, lng })),
    }));
    const graph = buildStreetGraphFromWays(
      rawWays,
      hit.centerLat,
      hit.centerLng,
      hit.radiusM
    );
    if (graph) {
      graphCache.set(key, graph);
    }
    return graph;
  } catch {
    return null;
  }
}

function writePersistentStreetGraph(
  key: string,
  centerLat: number,
  centerLng: number,
  radiusM: number,
  elements: OverpassElement[]
): void {
  try {
    const osmNodes = new Map<number, [number, number]>();
    for (const el of elements) {
      if (
        el.type === 'node' &&
        typeof el.id === 'number' &&
        typeof el.lat === 'number' &&
        typeof el.lon === 'number'
      ) {
        osmNodes.set(el.id, [
          Number(el.lat.toFixed(6)),
          Number(el.lon.toFixed(6)),
        ]);
      }
    }
    const compactWays: Array<Array<[number, number]>> = [];
    for (const el of elements) {
      if (el.type !== 'way' || !Array.isArray(el.nodes) || el.nodes.length < 2) {
        continue;
      }
      const pts: Array<[number, number]> = [];
      for (const nid of el.nodes) {
        const coords = osmNodes.get(nid);
        if (coords) pts.push(coords);
      }
      if (pts.length >= 2) {
        compactWays.push(pts);
      }
      if (compactWays.length >= 900) break;
    }
    if (compactWays.length === 0) return;

    const raw = safeLocalGet(STREET_CACHE_KEY);
    const existing = raw ? (JSON.parse(raw) as CachedStreetEntry[]) : [];
    const filtered = Array.isArray(existing)
      ? existing.filter((e) => e && e.key !== key)
      : [];
    const next: CachedStreetEntry[] = [
      {
        key,
        savedAt: Date.now(),
        centerLat,
        centerLng,
        radiusM,
        ways: compactWays,
      },
      ...filtered,
    ].slice(0, 2);
    safeLocalSet(STREET_CACHE_KEY, JSON.stringify(next));
  } catch {
    // Ignorar cuota de almacenamiento llena
  }
}

/**
 * Construye un grafo conectado de calles caminables a partir de polilíneas o nodos OSM.
 * Conserva la componente conexa principal para evitar callejones aislados sin salida.
 */
export function buildStreetGraphFromWays(
  ways: RawStreetWay[],
  centerLat: number,
  centerLng: number,
  radiusM: number,
  isSynthetic = false
): StreetGraph | null {
  const nodes: Record<string, StreetNode> = {};
  const adj: Record<string, StreetNeighbor[]> = {};
  const coordKeyToId = new Map<string, string>();
  const edgeSeen = new Set<string>();

  const getOrCreateNode = (pt: { id?: string; lat: number; lng: number }): string => {
    if (pt.id) {
      if (!nodes[pt.id]) {
        nodes[pt.id] = { id: pt.id, lat: pt.lat, lng: pt.lng };
        adj[pt.id] = [];
      }
      return pt.id;
    }
    const key = `${pt.lat.toFixed(6)},${pt.lng.toFixed(6)}`;
    const existing = coordKeyToId.get(key);
    if (existing) return existing;
    const id = `n_${coordKeyToId.size + 1}`;
    coordKeyToId.set(key, id);
    nodes[id] = { id, lat: pt.lat, lng: pt.lng };
    adj[id] = [];
    return id;
  };

  for (const way of ways) {
    if (!way.points || way.points.length < 2) continue;
    let prevId: string | null = null;
    for (const pt of way.points) {
      if (!Number.isFinite(pt.lat) || !Number.isFinite(pt.lng)) continue;
      const currId = getOrCreateNode(pt);
      if (prevId && prevId !== currId) {
        const pairKey =
          prevId < currId ? `${prevId}|${currId}` : `${currId}|${prevId}`;
        if (!edgeSeen.has(pairKey)) {
          const a = nodes[prevId];
          const b = nodes[currId];
          const distM = distanceMeters(a.lat, a.lng, b.lat, b.lng);
          if (distM >= 0.8 && distM <= 1200) {
            edgeSeen.add(pairKey);
            adj[prevId].push({ to: currId, distM });
            adj[currId].push({ to: prevId, distM });
          }
        }
      }
      prevId = currId;
    }
  }

  const allIds = Object.keys(nodes).filter((id) => (adj[id]?.length ?? 0) > 0);
  if (allIds.length < 2) return null;

  // Seleccionar la componente conexa más grande (priorizando cercanía al centro si empatan)
  const visited = new Set<string>();
  let bestComponent: string[] = [];

  for (const startId of allIds) {
    if (visited.has(startId)) continue;
    const comp: string[] = [];
    const queue: string[] = [startId];
    visited.add(startId);
    while (queue.length > 0) {
      const cur = queue.shift()!;
      comp.push(cur);
      for (const nb of adj[cur] || []) {
        if (!visited.has(nb.to)) {
          visited.add(nb.to);
          queue.push(nb.to);
        }
      }
    }
    if (comp.length > bestComponent.length) {
      bestComponent = comp;
    }
  }

  if (bestComponent.length < 2) return null;

  const keepSet = new Set(bestComponent);
  const prunedNodes: Record<string, StreetNode> = {};
  const prunedAdj: Record<string, StreetNeighbor[]> = {};
  for (const id of bestComponent) {
    prunedNodes[id] = nodes[id];
    prunedAdj[id] = (adj[id] || []).filter((nb) => keepSet.has(nb.to));
  }

  return {
    centerLat,
    centerLng,
    radiusM,
    nodes: prunedNodes,
    adj: prunedAdj,
    nodeIds: bestComponent,
    ...(isSynthetic ? { isSynthetic: true } : {}),
  };
}

export function buildStreetGraphFromOverpass(
  elements: OverpassElement[],
  centerLat: number,
  centerLng: number,
  radiusM: number
): StreetGraph | null {
  const osmNodes = new Map<number, { lat: number; lng: number }>();
  for (const el of elements) {
    if (
      el.type === 'node' &&
      typeof el.id === 'number' &&
      typeof el.lat === 'number' &&
      typeof el.lon === 'number'
    ) {
      osmNodes.set(el.id, { lat: el.lat, lng: el.lon });
    }
  }

  const ways: RawStreetWay[] = [];
  for (const el of elements) {
    if (el.type !== 'way' || !Array.isArray(el.nodes) || el.nodes.length < 2) {
      continue;
    }
    const pts: Array<{ id?: string; lat: number; lng: number }> = [];
    for (const nodeId of el.nodes) {
      const coords = osmNodes.get(nodeId);
      if (coords) {
        pts.push({ id: `osm_${nodeId}`, lat: coords.lat, lng: coords.lng });
      }
    }
    if (pts.length >= 2) {
      ways.push({ id: `way_${el.id}`, points: pts });
    }
  }

  return buildStreetGraphFromWays(ways, centerLat, centerLng, radiusM);
}

/**
 * Malla ortogonal de emergencia para evitar congelar los bots si todos los espejos Overpass
 * están caídos o sin red; en cuanto llega OSM real, los bots se reenganchan a las calles reales.
 */
export function buildSyntheticStreetGrid(
  centerLat: number,
  centerLng: number,
  radiusM: number
): StreetGraph {
  const spanM = Math.max(360, Math.min(1400, Math.round(radiusM + 100)));
  const stepM = Math.max(48, Math.min(75, Math.round(spanM / 8)));
  const steps = Math.max(4, Math.min(10, Math.floor(spanM / stepM)));
  const metersPerDegLat = 111320;
  const metersPerDegLng = Math.max(
    20000,
    111320 * Math.cos((centerLat * Math.PI) / 180)
  );

  const ways: RawStreetWay[] = [];
  for (let row = -steps; row <= steps; row++) {
    const pts: Array<{ id: string; lat: number; lng: number }> = [];
    const lat = centerLat + (row * stepM) / metersPerDegLat;
    for (let col = -steps; col <= steps; col++) {
      const lng = centerLng + (col * stepM) / metersPerDegLng;
      pts.push({ id: `grid_${row}_${col}`, lat, lng });
    }
    ways.push({ id: `row_${row}`, points: pts });
  }
  for (let col = -steps; col <= steps; col++) {
    const pts: Array<{ id: string; lat: number; lng: number }> = [];
    const lng = centerLng + (col * stepM) / metersPerDegLng;
    for (let row = -steps; row <= steps; row++) {
      const lat = centerLat + (row * stepM) / metersPerDegLat;
      pts.push({ id: `grid_${row}_${col}`, lat, lng });
    }
    ways.push({ id: `col_${col}`, points: pts });
  }

  const graph = buildStreetGraphFromWays(ways, centerLat, centerLng, spanM, true);
  if (graph) return graph;
  return {
    centerLat,
    centerLng,
    radiusM: spanM,
    nodes: {
      grid_c: { id: 'grid_c', lat: centerLat, lng: centerLng },
      grid_n: {
        id: 'grid_n',
        lat: centerLat + 55 / metersPerDegLat,
        lng: centerLng,
      },
    },
    adj: {
      grid_c: [{ to: 'grid_n', distM: 55 }],
      grid_n: [{ to: 'grid_c', distM: 55 }],
    },
    nodeIds: ['grid_c', 'grid_n'],
    isSynthetic: true,
  };
}

/**
 * Descarga las calles caminables alrededor de la zona desde OpenStreetMap (Overpass)
 * compitiendo en paralelo entre espejos y con caché persistente.
 */
export async function fetchStreetGraphForZone(
  lat: number,
  lng: number,
  radiusM: number
): Promise<StreetGraph | null> {
  if (typeof fetch !== 'function') return null;

  const queryRadius = Math.max(400, Math.min(1300, Math.round(radiusM + 180)));
  const cacheKey = getCacheKey(lat, lng, queryRadius);
  const cached = graphCache.get(cacheKey);
  if (cached) return cached;

  const persisted = readPersistentStreetGraph(cacheKey);
  if (persisted) return persisted;

  const existingPromise = inflightQueries.get(cacheKey);
  if (existingPromise) return existingPromise;

  const promise = (async (): Promise<StreetGraph | null> => {
    const query = `[out:json][timeout:10];way["highway"]["highway"!~"motorway|trunk|motorway_link|trunk_link|construction|proposed|raceway|corridor"][!"indoor"][!"building"]["area"!~"yes"](around:${queryRadius},${lat.toFixed(6)},${lng.toFixed(6)});(._;>;);out skel qt;`;

    const controllers = OVERPASS_ENDPOINTS.map(() => new AbortController());
    let settled = false;

    const tasks = OVERPASS_ENDPOINTS.map(async (endpoint, idx) => {
      const controller = controllers[idx];
      const timeoutId = globalThis.setTimeout(() => controller.abort(), 11000);
      try {
        const res = await fetch(endpoint, {
          method: 'POST',
          headers: {
            Accept: 'application/json, */*',
            'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
          },
          body: `data=${encodeURIComponent(query)}`,
          signal: controller.signal,
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const json = (await res.json()) as { elements?: OverpassElement[] };
        if (!Array.isArray(json.elements) || json.elements.length === 0) {
          throw new Error('Empty elements');
        }
        const graph = buildStreetGraphFromOverpass(
          json.elements,
          lat,
          lng,
          queryRadius
        );
        if (!graph || graph.nodeIds.length < 6) {
          throw new Error('Graph too small');
        }
        if (!settled) {
          settled = true;
          controllers.forEach((c, cIdx) => {
            if (cIdx !== idx) c.abort();
          });
          graphCache.set(cacheKey, graph);
          writePersistentStreetGraph(cacheKey, lat, lng, queryRadius, json.elements);
        }
        return graph;
      } finally {
        globalThis.clearTimeout(timeoutId);
      }
    });

    try {
      return await Promise.any(tasks);
    } catch {
      return null;
    }
  })();

  inflightQueries.set(cacheKey, promise);
  try {
    return await promise;
  } finally {
    inflightQueries.delete(cacheKey);
  }
}

export interface StreetSnapResult {
  lat: number;
  lng: number;
  nearestNodeId: string;
  edgeEndNodeId: string;
  distToStreetM: number;
}

/**
 * Proyecta unas coordenadas GPS sobre el tramo de calle más cercano del grafo.
 */
export function snapToStreet(
  graph: StreetGraph,
  lat: number,
  lng: number
): StreetSnapResult | null {
  if (graph.nodeIds.length === 0) return null;
  const metersPerDegLat = 111320;
  const metersPerDegLng = Math.max(
    20000,
    111320 * Math.cos((lat * Math.PI) / 180)
  );

  let bestDistSq = Infinity;
  let bestLat = lat;
  let bestLng = lng;
  let bestA = graph.nodeIds[0];
  let bestB = graph.nodeIds[0];

  const px = 0;
  const py = 0;

  for (const aId of graph.nodeIds) {
    const a = graph.nodes[aId];
    const ax = (a.lng - lng) * metersPerDegLng;
    const ay = (a.lat - lat) * metersPerDegLat;
    for (const nb of graph.adj[aId] || []) {
      if (aId > nb.to) continue;
      const b = graph.nodes[nb.to];
      const bx = (b.lng - lng) * metersPerDegLng;
      const by = (b.lat - lat) * metersPerDegLat;
      const abx = bx - ax;
      const aby = by - ay;
      const abLenSq = abx * abx + aby * aby;
      const t =
        abLenSq > 1e-6
          ? Math.max(0, Math.min(1, ((px - ax) * abx + (py - ay) * aby) / abLenSq))
          : 0;
      const projX = ax + t * abx;
      const projY = ay + t * aby;
      const dSq = projX * projX + projY * projY;
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        bestLat = a.lat + t * (b.lat - a.lat);
        bestLng = a.lng + t * (b.lng - a.lng);
        const distA = (ax - projX) ** 2 + (ay - projY) ** 2;
        const distB = (bx - projX) ** 2 + (by - projY) ** 2;
        if (distA <= distB) {
          bestA = aId;
          bestB = nb.to;
        } else {
          bestA = nb.to;
          bestB = aId;
        }
      }
    }
  }

  return {
    lat: bestLat,
    lng: bestLng,
    nearestNodeId: bestA,
    edgeEndNodeId: bestB,
    distToStreetM: Math.sqrt(bestDistSq),
  };
}

export function findNearestStreetNodeId(
  graph: StreetGraph,
  lat: number,
  lng: number,
  maxRadiusFromCenter?: { centerLat: number; centerLng: number; maxM: number }
): string | null {
  let bestId: string | null = null;
  let bestDist = Infinity;
  for (const id of graph.nodeIds) {
    const n = graph.nodes[id];
    if (
      maxRadiusFromCenter &&
      distanceMeters(
        n.lat,
        n.lng,
        maxRadiusFromCenter.centerLat,
        maxRadiusFromCenter.centerLng
      ) > maxRadiusFromCenter.maxM
    ) {
      continue;
    }
    const d = distanceMeters(lat, lng, n.lat, n.lng);
    if (d < bestDist) {
      bestDist = d;
      bestId = id;
    }
  }
  return bestId;
}

/**
 * Elige un punto aleatorio sobre calles/plazas transitables del grafo dentro de `maxRadiusM`
 * manteniendo separación respecto a otros puntos activos (ideal para Drops accesibles).
 */
export function pickAccessibleStreetPointInZone(
  graph: StreetGraph,
  safeCenter: { lat: number; lng: number },
  maxRadiusM: number,
  avoidPoints: Array<{ lat: number; lng: number }> = []
): { lat: number; lng: number } | null {
  if (graph.nodeIds.length === 0) return null;
  const limitM = Math.max(15, maxRadiusM);
  const minClearanceM = Math.min(45, Math.max(16, limitM * 0.25));

  const insideEdges: Array<{
    aLat: number;
    aLng: number;
    bLat: number;
    bLng: number;
  }> = [];

  for (const aId of graph.nodeIds) {
    const a = graph.nodes[aId];
    if (!a) continue;
    if (distanceMeters(a.lat, a.lng, safeCenter.lat, safeCenter.lng) > limitM) {
      continue;
    }
    for (const nb of graph.adj[aId] || []) {
      if (aId > nb.to) continue;
      const b = graph.nodes[nb.to];
      if (!b) continue;
      if (distanceMeters(b.lat, b.lng, safeCenter.lat, safeCenter.lng) <= limitM) {
        insideEdges.push({ aLat: a.lat, aLng: a.lng, bLat: b.lat, bLng: b.lng });
      }
    }
  }

  if (insideEdges.length > 0) {
    let bestPoint: { lat: number; lng: number } | null = null;
    let bestMinDist = -1;
    const sampleCount = Math.min(24, insideEdges.length * 2);
    for (let i = 0; i < sampleCount; i++) {
      const edge = insideEdges[Math.floor(Math.random() * insideEdges.length)];
      const t = 0.15 + Math.random() * 0.7;
      const cand = {
        lat: edge.aLat + (edge.bLat - edge.aLat) * t,
        lng: edge.aLng + (edge.bLng - edge.aLng) * t,
      };
      if (distanceMeters(cand.lat, cand.lng, safeCenter.lat, safeCenter.lng) > limitM) {
        continue;
      }
      if (avoidPoints.length === 0) return cand;
      let minDist = Infinity;
      for (const ap of avoidPoints) {
        const d = distanceMeters(cand.lat, cand.lng, ap.lat, ap.lng);
        if (d < minDist) minDist = d;
      }
      if (minDist >= minClearanceM) return cand;
      if (minDist > bestMinDist) {
        bestMinDist = minDist;
        bestPoint = cand;
      }
    }
    if (bestPoint) return bestPoint;
  }

  const insideNodes = graph.nodeIds.filter((id) => {
    const n = graph.nodes[id];
    return n && distanceMeters(n.lat, n.lng, safeCenter.lat, safeCenter.lng) <= limitM;
  });
  if (insideNodes.length > 0) {
    const picked = graph.nodes[insideNodes[Math.floor(Math.random() * insideNodes.length)]];
    return { lat: picked.lat, lng: picked.lng };
  }

  const nearestId = findNearestStreetNodeId(graph, safeCenter.lat, safeCenter.lng);
  if (nearestId && graph.nodes[nearestId]) {
    const n = graph.nodes[nearestId];
    return { lat: n.lat, lng: n.lng };
  }
  return null;
}

function reconstructStreetPath(
  cameFrom: Map<string, string>,
  endNodeId: string
): string[] {
  const path: string[] = [endNodeId];
  let walk = endNodeId;
  while (cameFrom.has(walk)) {
    walk = cameFrom.get(walk)!;
    path.unshift(walk);
  }
  return path;
}

class StreetMinHeap {
  private items: Array<{ id: string; f: number }> = [];

  get size(): number {
    return this.items.length;
  }

  push(id: string, f: number): void {
    this.items.push({ id, f });
    let idx = this.items.length - 1;
    while (idx > 0) {
      const parentIdx = (idx - 1) >> 1;
      if (this.items[parentIdx].f <= this.items[idx].f) break;
      const tmp = this.items[parentIdx];
      this.items[parentIdx] = this.items[idx];
      this.items[idx] = tmp;
      idx = parentIdx;
    }
  }

  pop(): string | null {
    if (this.items.length === 0) return null;
    const top = this.items[0].id;
    const last = this.items.pop()!;
    if (this.items.length > 0) {
      this.items[0] = last;
      let idx = 0;
      const len = this.items.length;
      while (true) {
        const left = idx * 2 + 1;
        const right = left + 1;
        let smallest = idx;
        if (left < len && this.items[left].f < this.items[smallest].f) {
          smallest = left;
        }
        if (right < len && this.items[right].f < this.items[smallest].f) {
          smallest = right;
        }
        if (smallest === idx) break;
        const tmp = this.items[idx];
        this.items[idx] = this.items[smallest];
        this.items[smallest] = tmp;
        idx = smallest;
      }
    }
    return top;
  }
}

/**
 * Busca el camino más corto por calles usando A* con cola binaria (O(E log V))
 * y respaldo parcial hacia el nodo explorado más cercano si se alcanza el límite de iteraciones.
 */
export function findStreetPath(
  graph: StreetGraph,
  fromNodeId: string,
  toNodeId: string,
  options?: {
    avoidPos?: { lat: number; lng: number; radiusM: number } | null;
    safeBoundary?: { lat: number; lng: number; maxRadiusM: number } | null;
    maxIterations?: number;
  }
): string[] {
  if (!graph.nodes[fromNodeId] || !graph.nodes[toNodeId]) return [];
  if (fromNodeId === toNodeId) return [toNodeId];

  const startNode = graph.nodes[fromNodeId];
  const goal = graph.nodes[toNodeId];
  const startH = distanceMeters(startNode.lat, startNode.lng, goal.lat, goal.lng);
  const gScore = new Map<string, number>([[fromNodeId, 0]]);
  const cameFrom = new Map<string, string>();
  const closed = new Set<string>();
  const openHeap = new StreetMinHeap();
  openHeap.push(fromNodeId, startH);

  const maxIter = options?.maxIterations ?? 15000;
  let bestFallbackNode: string | null = null;
  let bestFallbackDist = Infinity;

  let iter = 0;
  while (openHeap.size > 0 && iter < maxIter) {
    const current = openHeap.pop();
    if (!current) break;
    if (closed.has(current)) continue;
    iter++;

    if (current === toNodeId) {
      return reconstructStreetPath(cameFrom, current);
    }

    closed.add(current);
    const curNode = graph.nodes[current];
    if (curNode && current !== fromNodeId) {
      const distGoal = distanceMeters(curNode.lat, curNode.lng, goal.lat, goal.lng);
      if (distGoal < bestFallbackDist) {
        bestFallbackDist = distGoal;
        bestFallbackNode = current;
      }
    }

    const curG = gScore.get(current) ?? Infinity;

    for (const nb of graph.adj[current] || []) {
      if (closed.has(nb.to)) continue;
      const nbNode = graph.nodes[nb.to];
      if (!nbNode) continue;

      let stepCost = nb.distM;
      if (options?.avoidPos) {
        const dThreat = distanceMeters(
          nbNode.lat,
          nbNode.lng,
          options.avoidPos.lat,
          options.avoidPos.lng
        );
        if (dThreat < options.avoidPos.radiusM) {
          stepCost += (options.avoidPos.radiusM - dThreat) * 2.8;
        }
      }
      if (options?.safeBoundary) {
        const dSafe = distanceMeters(
          nbNode.lat,
          nbNode.lng,
          options.safeBoundary.lat,
          options.safeBoundary.lng
        );
        if (dSafe > options.safeBoundary.maxRadiusM) {
          stepCost += (dSafe - options.safeBoundary.maxRadiusM) * 4.5 + 120;
        }
      }

      const tentativeG = curG + stepCost;
      if (tentativeG < (gScore.get(nb.to) ?? Infinity)) {
        cameFrom.set(nb.to, current);
        gScore.set(nb.to, tentativeG);
        const h = distanceMeters(nbNode.lat, nbNode.lng, goal.lat, goal.lng);
        openHeap.push(nb.to, tentativeG + h);
      }
    }
  }

  if (bestFallbackNode) {
    return reconstructStreetPath(cameFrom, bestFallbackNode);
  }
  return [];
}

/**
 * Elige un nodo de calle inteligente para escapar de un buscador manteniendo la ruta dentro de zona segura,
 * con respaldos progresivos para no quedarse bloqueado si la zona es estrecha o las manzanas son irregulares.
 */
export function pickStreetEscapeTargetNode(
  graph: StreetGraph,
  fromNodeId: string,
  threatPos: { lat: number; lng: number },
  safeCenter: { lat: number; lng: number },
  safeRadiusM: number,
  recentNodeIds: string[] = []
): string | null {
  const fromNode = graph.nodes[fromNodeId];
  if (!fromNode) return null;
  const recentSet = new Set(recentNodeIds);
  const maxSafeM = Math.max(30, safeRadiusM * 0.84);

  // Explorar vecindario de hasta 4 saltos para encontrar intersecciones de huida reales
  const candidates = new Set<string>();
  const frontier: Array<{ id: string; depth: number }> = [{ id: fromNodeId, depth: 0 }];
  const visited = new Set<string>([fromNodeId]);

  while (frontier.length > 0 && candidates.size < 48) {
    const cur = frontier.shift()!;
    if (cur.depth >= 1) {
      candidates.add(cur.id);
    }
    if (cur.depth < 4) {
      for (const nb of graph.adj[cur.id] || []) {
        if (!visited.has(nb.to)) {
          visited.add(nb.to);
          frontier.push({ id: nb.to, depth: cur.depth + 1 });
        }
      }
    }
  }

  // Añadir algunos nodos de muestra más alejados para escapes largos
  const step = Math.max(1, Math.floor(graph.nodeIds.length / 18));
  for (let i = 0; i < graph.nodeIds.length; i += step) {
    candidates.add(graph.nodeIds[i]);
  }

  const currentThreatDist = distanceMeters(
    fromNode.lat,
    fromNode.lng,
    threatPos.lat,
    threatPos.lng
  );

  const scorePass = (
    safeLimitM: number,
    minSelfDistM: number,
    maxSelfDistM: number
  ): string | null => {
    let bestId: string | null = null;
    let bestScore = -Infinity;
    for (const id of candidates) {
      if (id === fromNodeId) continue;
      const n = graph.nodes[id];
      if (!n) continue;
      const distFromSafe = distanceMeters(n.lat, n.lng, safeCenter.lat, safeCenter.lng);
      if (distFromSafe > safeLimitM) continue;

      const distToThreat = distanceMeters(n.lat, n.lng, threatPos.lat, threatPos.lng);
      const distFromSelf = distanceMeters(n.lat, n.lng, fromNode.lat, fromNode.lng);
      if (distFromSelf < minSelfDistM || distFromSelf > maxSelfDistM) continue;

      let score = distToThreat * 1.4 - distFromSelf * 0.25;
      if (distToThreat > currentThreatDist + 15) {
        score += 35;
      }
      if (distFromSafe > safeRadiusM * 0.72) {
        score -= (distFromSafe - safeRadiusM * 0.72) * 1.1;
      }
      if (recentSet.has(id)) {
        score -= 45;
      }
      if (score > bestScore) {
        bestScore = score;
        bestId = id;
      }
    }
    return bestId;
  };

  const strictChoice = scorePass(maxSafeM, 12, 260);
  if (strictChoice) return strictChoice;

  const relaxedChoice = scorePass(Math.max(40, safeRadiusM * 0.96), 3, 450);
  if (relaxedChoice) return relaxedChoice;

  // Último respaldo: vecino directo más seguro / alejado de la amenaza
  const neighbors = graph.adj[fromNodeId] || [];
  let bestNb: string | null = null;
  let bestNbScore = -Infinity;
  for (const nb of neighbors) {
    const n = graph.nodes[nb.to];
    if (!n) continue;
    const distToThreat = distanceMeters(n.lat, n.lng, threatPos.lat, threatPos.lng);
    const distFromSafe = distanceMeters(n.lat, n.lng, safeCenter.lat, safeCenter.lng);
    const score =
      distToThreat * 1.3 -
      Math.max(0, distFromSafe - safeRadiusM * 0.85) * 1.8 -
      (recentSet.has(nb.to) ? 25 : 0);
    if (score > bestNbScore) {
      bestNbScore = score;
      bestNb = nb.to;
    }
  }
  return bestNb;
}

/**
 * Elige una intersección de calle cercana dentro de la zona segura para patrullar sin dar vueltas en bucle.
 */
export function pickStreetPatrolTargetNode(
  graph: StreetGraph,
  fromNodeId: string,
  safeCenter: { lat: number; lng: number },
  safeRadiusM: number,
  recentNodeIds: string[] = [],
  seedIndex = 0
): string | null {
  const fromNode = graph.nodes[fromNodeId];
  if (!fromNode) return null;
  const maxSafeM = Math.max(25, safeRadiusM * 0.84);
  const recentSet = new Set(recentNodeIds);
  const neighbors = graph.adj[fromNodeId] || [];

  const poolSet = new Set<string>();
  const bfs: Array<{ id: string; depth: number }> = [{ id: fromNodeId, depth: 0 }];
  const seen = new Set<string>([fromNodeId]);
  while (bfs.length > 0 && poolSet.size < 40) {
    const cur = bfs.shift()!;
    if (cur.depth >= 2) {
      poolSet.add(cur.id);
    }
    if (cur.depth < 4) {
      for (const nb of graph.adj[cur.id] || []) {
        if (!seen.has(nb.to)) {
          seen.add(nb.to);
          bfs.push({ id: nb.to, depth: cur.depth + 1 });
        }
      }
    }
  }

  const step = Math.max(1, Math.floor(graph.nodeIds.length / 28));
  for (let i = 0; i < graph.nodeIds.length; i += step) {
    poolSet.add(graph.nodeIds[(i + seedIndex * 3) % graph.nodeIds.length]);
  }

  const midTargets: string[] = [];
  for (const id of poolSet) {
    if (id === fromNodeId || recentSet.has(id)) continue;
    const n = graph.nodes[id];
    if (!n) continue;
    const dSafe = distanceMeters(n.lat, n.lng, safeCenter.lat, safeCenter.lng);
    if (dSafe > maxSafeM) continue;
    const dSelf = distanceMeters(n.lat, n.lng, fromNode.lat, fromNode.lng);
    if (dSelf >= 25 && dSelf <= 240) {
      midTargets.push(id);
    }
  }

  if (midTargets.length > 0) {
    return midTargets[Math.floor(Math.random() * midTargets.length)];
  }

  // Si no hay nodos a media distancia (zona pequeña o periferia), avanzar hacia un vecino dentro de zona o hacia el centro
  const safeNeighbors = neighbors.filter((nb) => {
    const n = graph.nodes[nb.to];
    return (
      n &&
      distanceMeters(n.lat, n.lng, safeCenter.lat, safeCenter.lng) <=
        Math.max(30, safeRadiusM * 0.94)
    );
  });
  const freshNeighbors = safeNeighbors.filter((nb) => !recentSet.has(nb.to));
  if (freshNeighbors.length > 0) {
    return freshNeighbors[Math.floor(Math.random() * freshNeighbors.length)].to;
  }
  if (safeNeighbors.length > 0) {
    return safeNeighbors[Math.floor(Math.random() * safeNeighbors.length)].to;
  }
  if (neighbors.length === 0) return null;

  // Elegir el vecino que acerque más al centro seguro cuando el bot está en el borde
  let bestTowardSafe = neighbors[0].to;
  let bestSafeDist = Infinity;
  for (const nb of neighbors) {
    const n = graph.nodes[nb.to];
    if (!n) continue;
    const d = distanceMeters(n.lat, n.lng, safeCenter.lat, safeCenter.lng);
    if (d < bestSafeDist) {
      bestSafeDist = d;
      bestTowardSafe = nb.to;
    }
  }
  return bestTowardSafe;
}

/**
 * Elige el vecino conectado de `fromNodeId` que más aproxima hacia un punto objetivo cuando
 * `findStreetPath` devuelve ruta trivial de un solo nodo.
 */
export function pickNextNeighborTowardPoint(
  graph: StreetGraph,
  fromNodeId: string,
  targetLat: number,
  targetLng: number,
  recentNodeIds: string[] = []
): string | null {
  const neighbors = graph.adj[fromNodeId] || [];
  if (neighbors.length === 0) return null;
  const recentSet = new Set(recentNodeIds);
  let bestId: string | null = null;
  let bestScore = Infinity;

  for (const nb of neighbors) {
    const n = graph.nodes[nb.to];
    if (!n) continue;
    const dist = distanceMeters(n.lat, n.lng, targetLat, targetLng);
    const penalty = neighbors.length > 1 && recentSet.has(nb.to) ? 14 : 0;
    if (dist + penalty < bestScore) {
      bestScore = dist + penalty;
      bestId = nb.to;
    }
  }
  return bestId;
}

/**
 * Avanza `stepM` metros siguiendo exactamente los segmentos de calle de `routeNodeIds`.
 */
export function advanceAlongStreetRoute(
  graph: StreetGraph,
  startLat: number,
  startLng: number,
  routeNodeIds: string[],
  stepM: number,
  fallbackHeadingRad: number
): {
  lat: number;
  lng: number;
  headingRad: number;
  remainingRoute: string[];
  reachedNodeIds: string[];
} {
  let curLat = startLat;
  let curLng = startLng;
  let remainingM = Math.max(0, stepM);
  const queue = [...routeNodeIds];
  const reachedNodeIds: string[] = [];
  let headingRad = fallbackHeadingRad;

  const metersPerDegLat = 111320;

  while (remainingM > 0.05 && queue.length > 0) {
    const targetId = queue[0];
    const targetNode = graph.nodes[targetId];
    if (!targetNode) {
      queue.shift();
      continue;
    }

    const metersPerDegLng = Math.max(
      20000,
      111320 * Math.cos((curLat * Math.PI) / 180)
    );
    const dy = (targetNode.lat - curLat) * metersPerDegLat;
    const dx = (targetNode.lng - curLng) * metersPerDegLng;
    const segDistM = Math.sqrt(dx * dx + dy * dy);

    if (segDistM <= 0.35) {
      curLat = targetNode.lat;
      curLng = targetNode.lng;
      reachedNodeIds.push(targetId);
      queue.shift();
      continue;
    }

    headingRad = Math.atan2(dy, dx);

    if (segDistM <= remainingM) {
      curLat = targetNode.lat;
      curLng = targetNode.lng;
      remainingM -= segDistM;
      reachedNodeIds.push(targetId);
      queue.shift();
    } else {
      const ratio = remainingM / segDistM;
      curLat += (targetNode.lat - curLat) * ratio;
      curLng += (targetNode.lng - curLng) * ratio;
      remainingM = 0;
    }
  }

  return {
    lat: curLat,
    lng: curLng,
    headingRad,
    remainingRoute: queue,
    reachedNodeIds,
  };
}
