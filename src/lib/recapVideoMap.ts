import { MAP_TILE_PROVIDERS } from './mapTileProviders';

export interface LatLngBoundsBox {
  minLat: number;
  maxLat: number;
  minLng: number;
  maxLng: number;
}

export interface CanvasRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface MercatorViewport {
  rect: CanvasRect;
  centerWx: number;
  centerWy: number;
  pixelsPerWorld: number;
  tileZoom: number;
  tiles: Array<{
    tx: number;
    ty: number;
    wrapTx: number;
    z: number;
    dx: number;
    dy: number;
    sizePx: number;
  }>;
  project: (lat: number, lng: number) => { x: number; y: number };
  metersToPx: (meters: number, refLat: number) => number;
}

const MAX_MERCATOR_LAT = 85.0511287798066;
const EARTH_CIRCUMFERENCE_M = 40075016.68557849;

export function lngToWorldX(lng: number): number {
  return (lng + 180) / 360;
}

export function latToWorldY(lat: number): number {
  const clamped = Math.max(-MAX_MERCATOR_LAT, Math.min(MAX_MERCATOR_LAT, lat));
  const rad = (clamped * Math.PI) / 180;
  return (1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2;
}

export function createMercatorViewport(
  bounds: LatLngBoundsBox,
  rect: CanvasRect
): MercatorViewport {
  const wxMin = lngToWorldX(bounds.minLng);
  const wxMax = lngToWorldX(bounds.maxLng);
  const wyMin = latToWorldY(bounds.maxLat); // norte = worldY menor
  const wyMax = latToWorldY(bounds.minLat); // sur = worldY mayor

  const spanWx = Math.max(1e-7, wxMax - wxMin);
  const spanWy = Math.max(1e-7, wyMax - wyMin);

  const pixelsPerWorld = Math.min(rect.width / spanWx, rect.height / spanWy);
  const exactZoom = Math.log2(Math.max(1, pixelsPerWorld) / 256);

  let tileZoom = Math.max(10, Math.min(18, Math.ceil(exactZoom)));

  const computeTileGrid = (z: number) => {
    const n = Math.pow(2, z);
    const centerWx = (wxMin + wxMax) / 2;
    const centerWy = (wyMin + wyMax) / 2;
    const visMinWx = centerWx - rect.width / 2 / pixelsPerWorld;
    const visMaxWx = centerWx + rect.width / 2 / pixelsPerWorld;
    const visMinWy = centerWy - rect.height / 2 / pixelsPerWorld;
    const visMaxWy = centerWy + rect.height / 2 / pixelsPerWorld;

    const txStart = Math.floor(visMinWx * n);
    const txEnd = Math.floor(visMaxWx * n);
    const tyStart = Math.max(0, Math.floor(visMinWy * n));
    const tyEnd = Math.min(n - 1, Math.floor(visMaxWy * n));
    const count = Math.max(0, txEnd - txStart + 1) * Math.max(0, tyEnd - tyStart + 1);
    return { n, centerWx, centerWy, txStart, txEnd, tyStart, tyEnd, count };
  };

  let grid = computeTileGrid(tileZoom);
  if (grid.count > 25 && tileZoom > 10) {
    tileZoom -= 1;
    grid = computeTileGrid(tileZoom);
  }

  const cx = rect.left + rect.width / 2;
  const cy = rect.top + rect.height / 2;
  const sizePx = pixelsPerWorld / grid.n;

  const tiles: MercatorViewport['tiles'] = [];
  for (let tx = grid.txStart; tx <= grid.txEnd; tx++) {
    const wrapTx = ((tx % grid.n) + grid.n) % grid.n;
    for (let ty = grid.tyStart; ty <= grid.tyEnd; ty++) {
      tiles.push({
        tx,
        ty,
        wrapTx,
        z: tileZoom,
        dx: cx + (tx / grid.n - grid.centerWx) * pixelsPerWorld,
        dy: cy + (ty / grid.n - grid.centerWy) * pixelsPerWorld,
        sizePx,
      });
    }
  }

  const project = (lat: number, lng: number) => ({
    x: cx + (lngToWorldX(lng) - grid.centerWx) * pixelsPerWorld,
    y: cy + (latToWorldY(lat) - grid.centerWy) * pixelsPerWorld,
  });

  const metersToPx = (meters: number, refLat: number) => {
    const cosLat = Math.max(0.15, Math.cos((refLat * Math.PI) / 180));
    const worldFraction = meters / (EARTH_CIRCUMFERENCE_M * cosLat);
    return Math.max(3, worldFraction * pixelsPerWorld);
  };

  return {
    rect,
    centerWx: grid.centerWx,
    centerWy: grid.centerWy,
    pixelsPerWorld,
    tileZoom,
    tiles,
    project,
    metersToPx,
  };
}

function buildTileCandidateUrls(
  primaryTemplate: string,
  z: number,
  x: number,
  y: number
): string[] {
  const formatTemplate = (template: string, subs: string[]) => {
    const sub = subs.length > 0 ? subs[(x + y) % subs.length] : 'a';
    return template
      .replace('{s}', sub)
      .replace('{z}', String(z))
      .replace('{x}', String(x))
      .replace('{y}', String(y));
  };

  const candidates = [formatTemplate(primaryTemplate, ['a', 'b', 'c'])];
  MAP_TILE_PROVIDERS.forEach((p) => {
    if (z <= p.maxNativeZoom) {
      candidates.push(formatTemplate(p.url, p.subdomains));
    }
  });
  return Array.from(new Set(candidates));
}

async function fetchTileAsUntaintedImage(
  urls: string[],
  timeoutMs = 3500
): Promise<HTMLImageElement | null> {
  for (const url of urls) {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(url, {
        mode: 'cors',
        cache: 'default',
        referrerPolicy: 'no-referrer',
        signal: controller.signal,
      });
      if (!res.ok) continue;
      const blob = await res.blob();
      const objUrl = URL.createObjectURL(blob);
      const img = await new Promise<HTMLImageElement | null>((resolve) => {
        const el = new Image();
        el.onload = () => {
          URL.revokeObjectURL(objUrl);
          resolve(el);
        };
        el.onerror = () => {
          URL.revokeObjectURL(objUrl);
          resolve(null);
        };
        el.src = objUrl;
      });
      if (img) return img;
    } catch {
      // Probar siguiente proveedor de tiles con CORS
    } finally {
      window.clearTimeout(timer);
    }
  }
  return null;
}

/**
 * Dibuja directamente los tiles Mercator reales dentro del rectángulo indicado de un Canvas 2D
 * manteniendo el lienzo libre de taint CORS (para exportar vídeo o tarjeta PNG).
 */
export async function drawMercatorTilesOnContext(params: {
  ctx: CanvasRenderingContext2D;
  viewport: MercatorViewport;
  tileUrlTemplate: string;
  scrimColor?: string;
  darkFallback?: boolean;
}): Promise<{ loadedTiles: number; totalTiles: number }> {
  const {
    ctx,
    viewport,
    tileUrlTemplate,
    scrimColor = 'rgba(15, 23, 42, 0.08)',
    darkFallback = true,
  } = params;
  const { rect, tiles } = viewport;

  ctx.save();
  ctx.beginPath();
  ctx.rect(rect.left, rect.top, rect.width, rect.height);
  ctx.clip();

  ctx.fillStyle = darkFallback ? '#0F172A' : '#E2E8F0';
  ctx.fillRect(rect.left, rect.top, rect.width, rect.height);

  // Rejilla sutil mientras cargan o por si algún tile falta
  ctx.strokeStyle = darkFallback
    ? 'rgba(148, 163, 184, 0.14)'
    : 'rgba(100, 116, 139, 0.2)';
  ctx.lineWidth = 1;
  for (let gx = rect.left; gx <= rect.left + rect.width; gx += 48) {
    ctx.beginPath();
    ctx.moveTo(gx, rect.top);
    ctx.lineTo(gx, rect.top + rect.height);
    ctx.stroke();
  }
  for (let gy = rect.top; gy <= rect.top + rect.height; gy += 48) {
    ctx.beginPath();
    ctx.moveTo(rect.left, gy);
    ctx.lineTo(rect.left + rect.width, gy);
    ctx.stroke();
  }

  let loadedTiles = 0;
  const images = await Promise.all(
    tiles.map((t) =>
      fetchTileAsUntaintedImage(
        buildTileCandidateUrls(tileUrlTemplate, t.z, t.wrapTx, t.ty)
      )
    )
  );

  images.forEach((img, idx) => {
    if (!img) return;
    const t = tiles[idx];
    ctx.drawImage(img, t.dx, t.dy, t.sizePx + 0.75, t.sizePx + 0.75);
    loadedTiles += 1;
  });

  if (loadedTiles > 0 && scrimColor) {
    ctx.fillStyle = scrimColor;
    ctx.fillRect(rect.left, rect.top, rect.width, rect.height);
  }

  ctx.restore();
  return { loadedTiles, totalTiles: tiles.length };
}

/**
 * Pre-renderiza los tiles reales del mapa en un canvas estático untainted para usarlo
 * como fondo de cada fotograma al exportar el vídeo del recorrido.
 */
export async function renderStaticBaseMapCanvas(params: {
  size: number;
  viewport: MercatorViewport;
  tileUrlTemplate: string;
}): Promise<{ canvas: HTMLCanvasElement; loadedTiles: number; totalTiles: number }> {
  const { size, viewport, tileUrlTemplate } = params;
  const { rect, tiles } = viewport;

  const baseCanvas = document.createElement('canvas');
  baseCanvas.width = size;
  baseCanvas.height = size;
  const ctx = baseCanvas.getContext('2d');
  if (!ctx) {
    return { canvas: baseCanvas, loadedTiles: 0, totalTiles: tiles.length };
  }

  // Marco exterior oscuro
  ctx.fillStyle = '#090F1A';
  ctx.fillRect(0, 0, size, size);

  const { loadedTiles, totalTiles } = await drawMercatorTilesOnContext({
    ctx,
    viewport,
    tileUrlTemplate,
    scrimColor: 'rgba(15, 23, 42, 0.08)',
    darkFallback: true,
  });

  // Borde limpio del marco del mapa
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.35)';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(rect.left, rect.top, rect.width, rect.height);

  return { canvas: baseCanvas, loadedTiles, totalTiles };
}

/**
 * Recorta y dibuja la región correspondiente de un mapa base maestro sobre un viewport dinámico
 * (soporta paneo/zoom en cámara de seguimiento sin volver a descargar tiles ni contaminar el canvas).
 */
export function drawBaseMapSlice(
  ctx: CanvasRenderingContext2D,
  masterCanvas: HTMLCanvasElement,
  masterViewport: MercatorViewport,
  frameViewport: MercatorViewport
): void {
  const { rect } = frameViewport;
  ctx.fillStyle = '#090F1A';
  ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);

  const mCx = masterViewport.rect.left + masterViewport.rect.width / 2;
  const mCy = masterViewport.rect.top + masterViewport.rect.height / 2;

  const halfWx = rect.width / 2 / frameViewport.pixelsPerWorld;
  const halfWy = rect.height / 2 / frameViewport.pixelsPerWorld;

  const wxLeft = frameViewport.centerWx - halfWx;
  const wxRight = frameViewport.centerWx + halfWx;
  const wyTop = frameViewport.centerWy - halfWy;
  const wyBottom = frameViewport.centerWy + halfWy;

  const rawSx = mCx + (wxLeft - masterViewport.centerWx) * masterViewport.pixelsPerWorld;
  const rawSy = mCy + (wyTop - masterViewport.centerWy) * masterViewport.pixelsPerWorld;
  const rawSw = (wxRight - wxLeft) * masterViewport.pixelsPerWorld;
  const rawSh = (wyBottom - wyTop) * masterViewport.pixelsPerWorld;

  if (rawSw <= 0 || rawSh <= 0) return;

  const clampedSx = Math.max(0, rawSx);
  const clampedSy = Math.max(0, rawSy);
  const clampedEx = Math.min(masterCanvas.width, rawSx + rawSw);
  const clampedEy = Math.min(masterCanvas.height, rawSy + rawSh);
  const clampedSw = clampedEx - clampedSx;
  const clampedSh = clampedEy - clampedSy;

  ctx.save();
  ctx.beginPath();
  ctx.rect(rect.left, rect.top, rect.width, rect.height);
  ctx.clip();

  ctx.fillStyle = '#0F172A';
  ctx.fillRect(rect.left, rect.top, rect.width, rect.height);

  if (clampedSw > 0.5 && clampedSh > 0.5) {
    const scaleX = rect.width / rawSw;
    const scaleY = rect.height / rawSh;
    const dx = rect.left + (clampedSx - rawSx) * scaleX;
    const dy = rect.top + (clampedSy - rawSy) * scaleY;
    const dw = clampedSw * scaleX;
    const dh = clampedSh * scaleY;
    ctx.drawImage(masterCanvas, clampedSx, clampedSy, clampedSw, clampedSh, dx, dy, dw, dh);
  }

  ctx.restore();
}
