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
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
];

const graphCache = new Map<string, StreetGraph>();
const inflightQueries = new Map<string, Promise<StreetGraph | null>>();

function getCacheKey(lat: number, lng: number, radiusM: number): string {
  const bucketR = Math.max(400, Math.round(radiusM / 150) * 150);
  return `${lat.toFixed(3)}:${lng.toFixed(3)}:${bucketR}`;
}

/**
 * Construye un grafo conectado de calles caminables a partir de polilíneas o nodos OSM.
 * Conserva la componente conexa principal para evitar callejones aislados sin salida.
 */
export function buildStreetGraphFromWays(
  ways: RawStreetWay[],
  centerLat: number,
  centerLng: number,
  radiusM: number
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
 * Descarga las calles caminables alrededor de la zona desde OpenStreetMap (Overpass)
 * con caché en memoria y respaldo automático entre espejos públicos.
 */
export async function fetchStreetGraphForZone(
  lat: number,
  lng: number,
  radiusM: number
): Promise<StreetGraph | null> {
  if (typeof fetch !== 'function') return null;

  const queryRadius = Math.max(450, Math.min(2200, Math.round(radiusM + 260)));
  const cacheKey = getCacheKey(lat, lng, queryRadius);
  const cached = graphCache.get(cacheKey);
  if (cached) return cached;

  const existingPromise = inflightQueries.get(cacheKey);
  if (existingPromise) return existingPromise;

  const promise = (async (): Promise<StreetGraph | null> => {
    const query = `[out:json][timeout:12];way["highway"]["highway"!~"motorway|trunk|motorway_link|trunk_link|construction|proposed|raceway|corridor"][!"indoor"][!"building"]["area"!~"yes"](around:${queryRadius},${lat.toFixed(6)},${lng.toFixed(6)});(._;>;);out skel qt;`;

    for (const endpoint of OVERPASS_ENDPOINTS) {
      const controller = new AbortController();
      const timeoutId = globalThis.setTimeout(() => controller.abort(), 9500);
      try {
        const res = await fetch(endpoint, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
          },
          body: `data=${encodeURIComponent(query)}`,
          signal: controller.signal,
        });
        if (!res.ok) continue;
        const json = (await res.json()) as { elements?: OverpassElement[] };
        if (!Array.isArray(json.elements) || json.elements.length === 0) continue;
        const graph = buildStreetGraphFromOverpass(
          json.elements,
          lat,
          lng,
          queryRadius
        );
        if (graph && graph.nodeIds.length >= 6) {
          graphCache.set(cacheKey, graph);
          return graph;
        }
      } catch {
        // Probar siguiente espejo Overpass
      } finally {
        globalThis.clearTimeout(timeoutId);
      }
    }
    return null;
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
  let bestFallbackDist = startH;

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
 * Elige un nodo de calle inteligente para escapar de un buscador manteniendo la ruta dentro de zona segura.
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

  // Explorar vecindario de hasta 3 saltos para encontrar intersecciones de huida reales
  const candidates = new Set<string>();
  const frontier: Array<{ id: string; depth: number }> = [{ id: fromNodeId, depth: 0 }];
  const visited = new Set<string>([fromNodeId]);

  while (frontier.length > 0 && candidates.size < 36) {
    const cur = frontier.shift()!;
    if (cur.depth >= 1) {
      candidates.add(cur.id);
    }
    if (cur.depth < 3) {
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

  let bestId: string | null = null;
  let bestScore = -Infinity;
  const currentThreatDist = distanceMeters(
    fromNode.lat,
    fromNode.lng,
    threatPos.lat,
    threatPos.lng
  );

  for (const id of candidates) {
    if (id === fromNodeId) continue;
    const n = graph.nodes[id];
    const distFromSafe = distanceMeters(n.lat, n.lng, safeCenter.lat, safeCenter.lng);
    if (distFromSafe > maxSafeM) continue;

    const distToThreat = distanceMeters(n.lat, n.lng, threatPos.lat, threatPos.lng);
    const distFromSelf = distanceMeters(n.lat, n.lng, fromNode.lat, fromNode.lng);
    if (distFromSelf < 12 || distFromSelf > 260) continue;

    let score = distToThreat * 1.4 - distFromSelf * 0.25;
    if (distToThreat > currentThreatDist + 15) {
      score += 35;
    }
    // Evitar quedar demasiado arrinconado en el borde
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
  const maxSafeM = Math.max(25, safeRadiusM * 0.82);
  const recentSet = new Set(recentNodeIds);
  const neighbors = graph.adj[fromNodeId] || [];

  // Si hay nodos en la zona a distancia media (40-180m), elegir uno para tener una ruta coherente de varios giros
  const midTargets: string[] = [];
  const step = Math.max(1, Math.floor(graph.nodeIds.length / 28));
  for (let i = 0; i < graph.nodeIds.length; i += step) {
    const id = graph.nodeIds[(i + seedIndex * 3) % graph.nodeIds.length];
    if (id === fromNodeId || recentSet.has(id)) continue;
    const n = graph.nodes[id];
    const dSafe = distanceMeters(n.lat, n.lng, safeCenter.lat, safeCenter.lng);
    if (dSafe > maxSafeM) continue;
    const dSelf = distanceMeters(
      n.lat,
      n.lng,
      graph.nodes[fromNodeId].lat,
      graph.nodes[fromNodeId].lng
    );
    if (dSelf >= 35 && dSelf <= 220) {
      midTargets.push(id);
    }
  }

  if (midTargets.length > 0) {
    return midTargets[Math.floor(Math.random() * midTargets.length)];
  }

  // Si no hay nodos a media distancia, avanzar a un vecino directo que no sea recién visitado
  const safeNeighbors = neighbors.filter((nb) => {
    const n = graph.nodes[nb.to];
    return (
      n &&
      distanceMeters(n.lat, n.lng, safeCenter.lat, safeCenter.lng) <= maxSafeM
    );
  });
  const freshNeighbors = safeNeighbors.filter((nb) => !recentSet.has(nb.to));
  const pool =
    freshNeighbors.length > 0
      ? freshNeighbors
      : safeNeighbors.length > 0
      ? safeNeighbors
      : neighbors;
  if (pool.length === 0) return null;
  return pool[Math.floor(Math.random() * pool.length)].to;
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
