import {
  ExtractionBeacon,
  MatchPathPoint,
  PlayerRole,
  StormZonePhase,
} from '../types/game';
import {
  formatActivityCalories,
  formatActivityDistance,
  formatActivityDuration,
} from './activityStats';
import { getMapTileSpec } from './preferences';
import {
  createMercatorViewport,
  drawMercatorTilesOnContext,
  LatLngBoundsBox,
} from './recapVideoMap';

export interface NormalizedRoutePoint {
  x: number;
  y: number;
}

export interface RouteBoxSpec {
  x: number;
  y: number;
  width: number;
  height: number;
  padding?: number;
}

/**
 * Proyecta coordenadas GPS (lat, lng) dentro de un rectángulo 2D preservando proporción real
 * mediante corrección equirectangular cos(latMedia).
 */
export function normalizeRouteToBox(
  points: Array<{ lat: number; lng: number }>,
  box: RouteBoxSpec
): NormalizedRoutePoint[] {
  if (points.length === 0) return [];
  const pad = Math.max(0, box.padding ?? 24);
  const innerW = Math.max(10, box.width - pad * 2);
  const innerH = Math.max(10, box.height - pad * 2);

  let sumLat = 0;
  for (const pt of points) {
    sumLat += pt.lat;
  }
  const avgLat = sumLat / points.length;
  const cosLat = Math.max(0.15, Math.cos((avgLat * Math.PI) / 180));

  const projected = points.map((pt) => ({
    px: pt.lng * cosLat,
    py: -pt.lat, // norte arriba
  }));

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const p of projected) {
    if (p.px < minX) minX = p.px;
    if (p.px > maxX) maxX = p.px;
    if (p.py < minY) minY = p.py;
    if (p.py > maxY) maxY = p.py;
  }

  const spanX = maxX - minX;
  const spanY = maxY - minY;
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;

  if (spanX < 1e-9 && spanY < 1e-9) {
    return points.map(() => ({ x: Math.round(cx), y: Math.round(cy) }));
  }

  const scale =
    spanX < 1e-9
      ? innerH / spanY
      : spanY < 1e-9
      ? innerW / spanX
      : Math.min(innerW / spanX, innerH / spanY);

  const midPx = (minX + maxX) / 2;
  const midPy = (minY + maxY) / 2;

  return projected.map((p) => ({
    x: Number((cx + (p.px - midPx) * scale).toFixed(2)),
    y: Number((cy + (p.py - midPy) * scale).toFixed(2)),
  }));
}

/**
 * Calcula una caja geográfica centrada sobre la ruta, baliza y zonas para
 * renderizar tiles reales de mapa en la tarjeta resumen PNG.
 */
export function computeShareCardMapBounds(params: {
  routePoints: Array<{ lat: number; lng: number }>;
  activeZones?: StormZonePhase[];
  extractionBeacon?: ExtractionBeacon | null;
}): LatLngBoundsBox | null {
  const { routePoints, activeZones = [], extractionBeacon = null } = params;
  let minLat = Infinity;
  let maxLat = -Infinity;
  let minLng = Infinity;
  let maxLng = -Infinity;

  const expand = (lat: number, lng: number) => {
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;
    if (lat < minLat) minLat = lat;
    if (lat > maxLat) maxLat = lat;
    if (lng < minLng) minLng = lng;
    if (lng > maxLng) maxLng = lng;
  };

  routePoints.forEach((pt) => expand(pt.lat, pt.lng));
  if (extractionBeacon) {
    expand(extractionBeacon.lat, extractionBeacon.lng);
  }

  // Si no hay ruta suficiente (o solo 1 punto), usar la zona activa para encuadrar el barrio real
  const firstZone = activeZones[0];
  if (firstZone) {
    const useFullZoneRadius = routePoints.length < 2;
    const radiusFactor = useFullZoneRadius ? 0.92 : 0.45;
    const dLat = (firstZone.radius / 111320) * radiusFactor;
    const dLng = dLat / Math.max(0.2, Math.cos((firstZone.lat * Math.PI) / 180));
    expand(firstZone.lat - dLat, firstZone.lng - dLng);
    expand(firstZone.lat + dLat, firstZone.lng + dLng);
  }

  if (!Number.isFinite(minLat)) {
    return null;
  }

  const centerLat = (minLat + maxLat) / 2;
  const minSpanLat = 0.0022; // ~240m mínimo para leer calles claras
  const minSpanLng = minSpanLat / Math.max(0.25, Math.cos((centerLat * Math.PI) / 180));
  const spanLat = Math.max(minSpanLat, maxLat - minLat);
  const spanLng = Math.max(minSpanLng, maxLng - minLng);

  const padLat = spanLat * 0.24;
  const padLng = spanLng * 0.24;
  const halfLat = spanLat / 2 + padLat;
  const halfLng = spanLng / 2 + padLng;
  const centerLng = (minLng + maxLng) / 2;

  return {
    minLat: centerLat - halfLat,
    maxLat: centerLat + halfLat,
    minLng: centerLng - halfLng,
    maxLng: centerLng + halfLng,
  };
}

export interface MatchShareCardInput {
  didWin: boolean;
  playerName: string;
  playerEmoji: string;
  myRole: PlayerRole;
  modeLabel: string;
  reasonText: string;
  playedAtIso?: string;
  meters: number;
  caloriesKcal: number;
  estimatedSteps: number;
  activeSec: number;
  avgSpeedKmh: number;
  routePoints?: MatchPathPoint[];
  activeZones?: StormZonePhase[];
  extractionBeacon?: ExtractionBeacon | null;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function formatCardDate(iso?: string): string {
  try {
    const d = iso ? new Date(iso) : new Date();
    if (Number.isNaN(d.getTime())) return 'Hoy';
    return d.toLocaleDateString('es-ES', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });
  } catch {
    return 'Hoy';
  }
}

export async function generateMatchShareCardBlob(
  input: MatchShareCardInput
): Promise<Blob> {
  const W = 1080;
  const H = 1350;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('No se pudo inicializar el lienzo de tarjeta.');
  }

  const accent = input.didWin ? '#10B981' : '#F43F5E';
  const accentSoft = input.didWin
    ? 'rgba(16, 185, 129, 0.22)'
    : 'rgba(244, 63, 94, 0.20)';
  const accentBright = input.didWin ? '#6EE7B7' : '#FDA4AF';

  // Fondo táctico con degradado profundo
  const bgGrad = ctx.createLinearGradient(0, 0, 0, H);
  bgGrad.addColorStop(0, '#090E1A');
  bgGrad.addColorStop(0.55, '#0F172A');
  bgGrad.addColorStop(1, '#060913');
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, W, H);

  // Halo superior suave acorde al resultado
  const glowGrad = ctx.createRadialGradient(W * 0.5, 180, 30, W * 0.5, 180, 560);
  glowGrad.addColorStop(0, accentSoft);
  glowGrad.addColorStop(1, 'rgba(9, 14, 26, 0)');
  ctx.fillStyle = glowGrad;
  ctx.fillRect(0, 0, W, 680);

  // Marco interior nítido
  drawRoundedRect(ctx, 38, 38, W - 76, H - 76, 36);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.1)';
  ctx.lineWidth = 2;
  ctx.stroke();

  // Cabecera: Marca Baliza Hunt + Fecha / Modo
  const padX = 78;
  ctx.fillStyle = accent;
  drawRoundedRect(ctx, padX, 82, 42, 42, 12);
  ctx.fill();
  ctx.fillStyle = '#06281E';
  ctx.beginPath();
  ctx.arc(padX + 21, 103, 9, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#FFFFFF';
  ctx.beginPath();
  ctx.arc(padX + 21, 103, 4, 0, Math.PI * 2);
  ctx.fill();

  ctx.font = '800 32px "Outfit", system-ui, sans-serif';
  ctx.fillStyle = '#F8FAFC';
  ctx.textBaseline = 'middle';
  ctx.fillText('Baliza ', padX + 58, 105);
  const balizaW = ctx.measureText('Baliza ').width;
  ctx.fillStyle = '#34D399';
  ctx.fillText('Hunt', padX + 58 + balizaW, 105);

  ctx.textAlign = 'right';
  ctx.font = '600 22px "JetBrains Mono", monospace';
  ctx.fillStyle = '#94A3B8';
  ctx.fillText(
    `${formatCardDate(input.playedAtIso)} · ${input.modeLabel}`,
    W - padX,
    104
  );
  ctx.textAlign = 'left';

  // Bloque Victoria / Derrota + jugador
  ctx.font = '700 24px "JetBrains Mono", monospace';
  ctx.fillStyle = accentBright;
  ctx.fillText(
    `${input.playerEmoji}  ${input.playerName.toUpperCase()}  ·  ${
      input.myRole === 'seeker' ? 'BUSCADOR' : 'FUGITIVO'
    }`,
    padX,
    194
  );

  ctx.font = '900 94px "Outfit", system-ui, sans-serif';
  ctx.fillStyle = '#FFFFFF';
  ctx.fillText(input.didWin ? 'VICTORIA' : 'DERROTA', padX, 274);

  ctx.font = '500 27px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillStyle = '#CBD5E1';
  const trimmedReason =
    input.reasonText.length > 58
      ? `${input.reasonText.slice(0, 56)}…`
      : input.reasonText;
  ctx.fillText(trimmedReason, padX, 344);

  // Recuadro del mapa real con recorrido GPS, zona y baliza
  const mapBox = {
    x: padX,
    y: 396,
    width: W - padX * 2,
    height: 430,
  };

  ctx.save();
  drawRoundedRect(ctx, mapBox.x, mapBox.y, mapBox.width, mapBox.height, 28);
  ctx.clip();

  const route = (input.routePoints || []).map((pt) => ({
    lat: pt.lat,
    lng: pt.lng,
  }));
  const zones = input.activeZones || [];
  const bounds = computeShareCardMapBounds({
    routePoints: route,
    activeZones: zones,
    extractionBeacon: input.extractionBeacon,
  });

  if (bounds) {
    const viewport = createMercatorViewport(bounds, {
      left: mapBox.x,
      top: mapBox.y,
      width: mapBox.width,
      height: mapBox.height,
    });
    const tileSpec = getMapTileSpec();
    const { loadedTiles } = await drawMercatorTilesOnContext({
      ctx,
      viewport,
      tileUrlTemplate: tileSpec.url,
      scrimColor: 'rgba(15, 23, 42, 0.14)',
      darkFallback: true,
    });

    // Dibujar zonas seguras sobre el mapa real
    const firstZone = zones[0];
    if (firstZone) {
      const zCenter = viewport.project(firstZone.lat, firstZone.lng);
      const zRadiusPx = viewport.metersToPx(firstZone.radius, firstZone.lat);
      ctx.save();
      ctx.strokeStyle = 'rgba(124, 58, 237, 0.72)';
      ctx.lineWidth = 3;
      ctx.setLineDash([10, 8]);
      ctx.beginPath();
      ctx.arc(zCenter.x, zCenter.y, zRadiusPx, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    const lastZone = zones[zones.length - 1];
    if (lastZone) {
      const lCenter = viewport.project(lastZone.lat, lastZone.lng);
      const lRadiusPx = viewport.metersToPx(lastZone.radius, lastZone.lat);
      ctx.save();
      ctx.fillStyle =
        loadedTiles > 0
          ? 'rgba(109, 40, 217, 0.22)'
          : 'rgba(109, 40, 217, 0.30)';
      ctx.beginPath();
      ctx.rect(mapBox.x, mapBox.y, mapBox.width, mapBox.height);
      ctx.arc(lCenter.x, lCenter.y, lRadiusPx, 0, Math.PI * 2, true);
      ctx.fill('evenodd');

      ctx.strokeStyle = '#7C3AED';
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.arc(lCenter.x, lCenter.y, lRadiusPx, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // Dibujar recorrido GPS real
    if (route.length >= 2) {
      const projectedRoute = route.map((pt) => viewport.project(pt.lat, pt.lng));

      // Contorno oscuro para máxima legibilidad sobre calles claras
      ctx.beginPath();
      projectedRoute.forEach((p, idx) => {
        if (idx === 0) ctx.moveTo(p.x, p.y);
        else ctx.lineTo(p.x, p.y);
      });
      ctx.strokeStyle = 'rgba(15, 23, 42, 0.85)';
      ctx.lineWidth = 12;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.stroke();

      // Trazo principal
      ctx.beginPath();
      projectedRoute.forEach((p, idx) => {
        if (idx === 0) ctx.moveTo(p.x, p.y);
        else ctx.lineTo(p.x, p.y);
      });
      ctx.strokeStyle = accent;
      ctx.lineWidth = 6.5;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.stroke();

      // Puntos Inicio y Fin
      const startPt = projectedRoute[0];
      const endPt = projectedRoute[projectedRoute.length - 1];
      ctx.fillStyle = '#38BDF8';
      ctx.beginPath();
      ctx.arc(startPt.x, startPt.y, 9, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 3;
      ctx.stroke();

      ctx.fillStyle = accent;
      ctx.beginPath();
      ctx.arc(endPt.x, endPt.y, 11, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 3;
      ctx.stroke();
    } else if (route.length === 1) {
      const onlyPt = viewport.project(route[0].lat, route[0].lng);
      ctx.fillStyle = accent;
      ctx.beginPath();
      ctx.arc(onlyPt.x, onlyPt.y, 12, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 3;
      ctx.stroke();
    }

    // Dibujar Baliza de extracción
    if (input.extractionBeacon) {
      const bp = viewport.project(
        input.extractionBeacon.lat,
        input.extractionBeacon.lng
      );
      const br = Math.max(
        13,
        viewport.metersToPx(input.extractionBeacon.radiusM, input.extractionBeacon.lat)
      );
      ctx.fillStyle = 'rgba(16, 185, 129, 0.28)';
      ctx.strokeStyle = '#059669';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(bp.x, bp.y, br, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#10B981';
      ctx.beginPath();
      ctx.arc(bp.x, bp.y, 10, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#FEF08A';
      ctx.lineWidth = 2.5;
      ctx.stroke();
    }
  } else {
    // Fallback radar limpio si no hubo coordenadas registradas
    ctx.fillStyle = '#0F172A';
    ctx.fillRect(mapBox.x, mapBox.y, mapBox.width, mapBox.height);
    const cx = mapBox.x + mapBox.width / 2;
    const cy = mapBox.y + mapBox.height / 2;
    [150, 95, 42].forEach((rad) => {
      ctx.beginPath();
      ctx.arc(cx, cy, rad, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(16, 185, 129, 0.25)';
      ctx.lineWidth = 2;
      ctx.stroke();
    });
    ctx.fillStyle = accent;
    ctx.beginPath();
    ctx.arc(cx, cy, 12, 0, Math.PI * 2);
    ctx.fill();
  }

  // Etiqueta esquina del mapa con fondo legible sobre calles claras u oscuras
  const tagText = 'MAPA Y TRAZADO DE PARTIDA';
  ctx.font = '700 16px "JetBrains Mono", monospace';
  const tagW = ctx.measureText(tagText).width + 26;
  drawRoundedRect(ctx, mapBox.x + 18, mapBox.y + 18, tagW, 34, 10);
  ctx.fillStyle = 'rgba(9, 14, 26, 0.84)';
  ctx.fill();
  ctx.fillStyle = '#F8FAFC';
  ctx.textBaseline = 'middle';
  ctx.fillText(tagText, mapBox.x + 31, mapBox.y + 35);
  ctx.restore();

  // Borde limpio del marco del mapa
  drawRoundedRect(ctx, mapBox.x, mapBox.y, mapBox.width, mapBox.height, 28);
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.28)';
  ctx.lineWidth = 2;
  ctx.stroke();

  // Cuadrícula de estadísticas físicas (2 x 2)
  const statsTop = 862;
  const colGap = 24;
  const rowGap = 24;
  const cardW = (W - padX * 2 - colGap) / 2;
  const cardH = 160;

  const cards = [
    {
      label: 'DISTANCIA RECORRIDA',
      value: formatActivityDistance(input.meters),
      color: '#38BDF8',
    },
    {
      label: 'CALORÍAS QUEMADAS',
      value: formatActivityCalories(input.caloriesKcal),
      color: '#FB923C',
    },
    {
      label: 'PASOS ESTIMADOS',
      value: `${input.estimatedSteps.toLocaleString('es-ES')}`,
      color: '#34D399',
    },
    {
      label: 'TIEMPO Y RITMO MEDIO',
      value: `${formatActivityDuration(input.activeSec)} · ${input.avgSpeedKmh.toFixed(1)} km/h`,
      color: '#C4B5FD',
    },
  ];

  cards.forEach((c, idx) => {
    const col = idx % 2;
    const row = Math.floor(idx / 2);
    const x = padX + col * (cardW + colGap);
    const y = statsTop + row * (cardH + rowGap);

    drawRoundedRect(ctx, x, y, cardW, cardH, 24);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.04)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.1)';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.font = '700 19px "JetBrains Mono", monospace';
    ctx.fillStyle = c.color;
    ctx.fillText(c.label, x + 28, y + 48);

    ctx.font = '800 44px "JetBrains Mono", monospace';
    ctx.fillStyle = '#F8FAFC';
    ctx.fillText(c.value, x + 28, y + 108);
  });

  // Pie de tarjeta
  ctx.font = '600 21px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillStyle = '#64748B';
  ctx.fillText('Escondite GPS en el mundo real', padX, H - 86);
  ctx.textAlign = 'right';
  ctx.font = '700 21px "JetBrains Mono", monospace';
  ctx.fillStyle = '#94A3B8';
  ctx.fillText('Baliza Hunt', W - padX, H - 86);
  ctx.textAlign = 'left';

  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          reject(new Error('No se pudo exportar la imagen PNG.'));
          return;
        }
        resolve(blob);
      },
      'image/png',
      0.95
    );
  });
}

export async function shareOrDownloadMatchCard(
  blob: Blob,
  filename: string,
  shareTitle = 'Mi resumen en Baliza Hunt'
): Promise<'shared' | 'downloaded'> {
  const file = new File([blob], filename, { type: 'image/png' });
  const nav = navigator as Navigator & {
    canShare?: (data: ShareData) => boolean;
  };
  if (typeof nav.share === 'function') {
    try {
      if (!nav.canShare || nav.canShare({ files: [file] })) {
        await nav.share({
          title: shareTitle,
          text: shareTitle,
          files: [file],
        });
        return 'shared';
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        throw err;
      }
      // Continuar con descarga directa si share con archivos no está soportado
    }
  }

  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
  return 'downloaded';
}
