import React, { useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { Film, Footprints, Loader2, Pause, Play, RotateCcw } from 'lucide-react';
import { sanitizeAvatarPhoto } from '../lib/avatarPhoto';
import {
  getMapTileSpec,
  loadPreferences,
  subscribePreferences,
} from '../lib/preferences';
import { sanitizeHexColor } from '../lib/storage';
import {
  createMercatorViewport,
  drawBaseMapSlice,
  LatLngBoundsBox,
  renderStaticBaseMapCanvas,
} from '../lib/recapVideoMap';
import {
  evaluateStormAtElapsed,
  formatDurationSec,
  getStormMaskRings,
  VALENCIA_CENTER,
} from '../lib/zones';
import {
  CaughtRecord,
  ExtractionBeacon,
  InfectedRecord,
  MatchPathPoint,
  PlayerCosmetics,
  PlayerRecapRoute,
  PlayerRecord,
  PlayerRole,
  StormZonePhase,
} from '../types/game';
import { PlayerAvatar } from './PlayerAvatar';

export type RecapCameraMode = 'full' | 'follow_player' | 'follow_zone' | 'fit_players';

interface MatchRecapMapProps {
  players: PlayerRecord[];
  roles: Record<string, PlayerRole>;
  caughtMap: Record<string, CaughtRecord>;
  infectedMap?: Record<string, InfectedRecord>;
  recapRoutes: Record<string, PlayerRecapRoute>;
  activeZones: StormZonePhase[];
  extractionBeacon?: ExtractionBeacon | null;
  matchDurationSec: number;
  matchStartedAt?: string | null;
  rouletteDurationMs?: number;
  playerCosmetics?: Record<string, PlayerCosmetics>;
}

interface TimelineEventEntry {
  playerId: string;
  playerName: string;
  kind: 'caught' | 'infected';
  tSec: number;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatDistanceMeters(meters: number): string {
  if (meters >= 1000) {
    return `${(meters / 1000).toFixed(2)} km`;
  }
  return `${Math.round(meters)} m`;
}

function getPointsAtTime(
  points: MatchPathPoint[],
  tSec: number
): Array<{ lat: number; lng: number; hidden: boolean }> {
  if (points.length === 0) return [];
  const result: Array<{ lat: number; lng: number; hidden: boolean }> = [];

  for (let i = 0; i < points.length; i++) {
    const pt = points[i];
    if (pt.tSec <= tSec) {
      result.push({ lat: pt.lat, lng: pt.lng, hidden: Boolean(pt.hidden) });
    } else {
      const prev = points[i - 1];
      if (prev && pt.tSec > prev.tSec) {
        const ratio = Math.max(
          0,
          Math.min(1, (tSec - prev.tSec) / (pt.tSec - prev.tSec))
        );
        result.push({
          lat: prev.lat + (pt.lat - prev.lat) * ratio,
          lng: prev.lng + (pt.lng - prev.lng) * ratio,
          hidden: Boolean(prev.hidden),
        });
      }
      break;
    }
  }

  return result;
}

function groupPointsByHidden(
  pts: Array<{ lat: number; lng: number; hidden: boolean }>
): Array<{ hidden: boolean; points: Array<{ lat: number; lng: number }> }> {
  if (pts.length < 2) return [];
  const segments: Array<{
    hidden: boolean;
    points: Array<{ lat: number; lng: number }>;
  }> = [];
  let currentHidden = pts[0].hidden;
  let currentPts: Array<{ lat: number; lng: number }> = [
    { lat: pts[0].lat, lng: pts[0].lng },
  ];

  for (let i = 1; i < pts.length; i++) {
    const pt = pts[i];
    currentPts.push({ lat: pt.lat, lng: pt.lng });
    if (pt.hidden !== currentHidden && i < pts.length - 1) {
      segments.push({ hidden: currentHidden, points: currentPts });
      currentHidden = pt.hidden;
      currentPts = [{ lat: pt.lat, lng: pt.lng }];
    }
  }
  if (currentPts.length >= 2) {
    segments.push({ hidden: currentHidden, points: currentPts });
  }
  return segments;
}

function resolveEventTimestampSec(
  isoAt: string | undefined,
  anchorMs: number | null,
  fallbackRoute: PlayerRecapRoute | undefined,
  maxTimelineSec: number
): number | null {
  if (!isoAt) return null;
  const parsed = new Date(isoAt).getTime();
  if (anchorMs !== null && !Number.isNaN(parsed)) {
    const rel = (parsed - anchorMs) / 1000;
    if (rel >= 0 && rel <= maxTimelineSec + 10) {
      return Math.max(0.15, Math.min(maxTimelineSec, rel));
    }
  }
  const lastPt = fallbackRoute?.points[fallbackRoute.points.length - 1];
  if (lastPt) {
    return Math.max(0.15, Math.min(maxTimelineSec, lastPt.tSec));
  }
  return maxTimelineSec;
}

export const MatchRecapMap: React.FC<MatchRecapMapProps> = ({
  players,
  roles,
  caughtMap,
  infectedMap = {},
  recapRoutes,
  activeZones,
  extractionBeacon,
  matchDurationSec,
  matchStartedAt = null,
  rouletteDurationMs = 0,
  playerCosmetics = {},
}) => {
  const maxTimelineSec = useMemo(() => {
    let maxT = Math.max(1, Math.ceil(matchDurationSec));
    Object.values(recapRoutes).forEach((route) => {
      const last = route.points[route.points.length - 1];
      if (last && last.tSec > maxT) {
        maxT = Math.ceil(last.tSec);
      }
    });
    return maxT;
  }, [recapRoutes, matchDurationSec]);

  const anchorMs = useMemo(() => {
    if (!matchStartedAt) return null;
    const parsed = new Date(matchStartedAt).getTime();
    if (Number.isNaN(parsed)) return null;
    return parsed + (rouletteDurationMs ?? 0);
  }, [matchStartedAt, rouletteDurationMs]);

  const playerEvents = useMemo(() => {
    const caughtTSecMap: Record<string, number> = {};
    const infectTSecMap: Record<string, number> = {};
    const timeline: TimelineEventEntry[] = [];

    players.forEach((p) => {
      const route = recapRoutes[p.id];
      const caught = caughtMap[p.id];
      if (caught) {
        const tSec = resolveEventTimestampSec(
          caught.at,
          anchorMs,
          route,
          maxTimelineSec
        );
        if (tSec !== null) {
          caughtTSecMap[p.id] = tSec;
          timeline.push({
            playerId: p.id,
            playerName: p.name,
            kind: 'caught',
            tSec,
          });
        }
      }
      const infected = infectedMap[p.id];
      if (infected) {
        const tSec = resolveEventTimestampSec(
          infected.at,
          anchorMs,
          route,
          maxTimelineSec
        );
        if (tSec !== null) {
          infectTSecMap[p.id] = tSec;
          timeline.push({
            playerId: p.id,
            playerName: p.name,
            kind: 'infected',
            tSec,
          });
        }
      }
    });

    timeline.sort((a, b) => a.tSec - b.tSec);
    return { caughtTSecMap, infectTSecMap, timeline };
  }, [players, recapRoutes, caughtMap, infectedMap, anchorMs, maxTimelineSec]);

  const [hiddenIds, setHiddenIds] = useState<Record<string, boolean>>({});
  const [replaySec, setReplaySec] = useState<number>(maxTimelineSec);
  const [isPlaying, setIsPlaying] = useState(false);
  const [playSpeed, setPlaySpeed] = useState<1 | 4 | 10>(4);
  const [cameraMode, setCameraMode] = useState<RecapCameraMode>('full');
  const [followPlayerId, setFollowPlayerId] = useState<string>(
    () => players[0]?.id ?? ''
  );
  const [exportProgress, setExportProgress] = useState<number | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const stormRendererRef = useRef<L.SVG | null>(null);
  const contextLayerRef = useRef<L.LayerGroup | null>(null);
  const routesLayerRef = useRef<L.LayerGroup | null>(null);

  useEffect(() => {
    if (!players.some((p) => p.id === followPlayerId) && players[0]) {
      setFollowPlayerId(players[0].id);
    }
  }, [players, followPlayerId]);

  useEffect(() => {
    if (!isPlaying) {
      setReplaySec(maxTimelineSec);
    }
  }, [maxTimelineSec]);

  // Bucle de reproducción del recorrido temporal
  useEffect(() => {
    if (!isPlaying) return;
    let rafId = 0;
    let lastMs = performance.now();

    const tick = (now: number) => {
      const dt = Math.min(0.08, Math.max(0.001, (now - lastMs) / 1000));
      lastMs = now;
      setReplaySec((prev) => {
        const next = prev + dt * playSpeed;
        if (next >= maxTimelineSec) {
          setIsPlaying(false);
          return maxTimelineSec;
        }
        return next;
      });
      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [isPlaying, playSpeed, maxTimelineSec]);

  // Inicializar mapa Leaflet de recapitulación
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    const allCoords: [number, number][] = [];
    Object.values(recapRoutes).forEach((route) => {
      route.points.forEach((pt) => allCoords.push([pt.lat, pt.lng]));
    });
    const firstZone = activeZones[0];
    const centerLat = allCoords[0]?.[0] ?? firstZone?.lat ?? VALENCIA_CENTER.lat;
    const centerLng = allCoords[0]?.[1] ?? firstZone?.lng ?? VALENCIA_CENTER.lng;

    const map = L.map(containerRef.current, {
      center: [centerLat, centerLng],
      zoom: 16,
      zoomControl: true,
    });

    const initialTile = getMapTileSpec(loadPreferences().mapStyle);
    const tileLayer = L.tileLayer(initialTile.url, {
      attribution: initialTile.attribution,
      maxZoom: 19,
    }).addTo(map);

    const unsubscribePrefs = subscribePreferences((prefs) => {
      const nextSpec = getMapTileSpec(prefs.mapStyle);
      tileLayer.setUrl(nextSpec.url);
    });

    const stormRenderer = L.svg({ padding: 1.2 }).addTo(map);
    const contextGroup = L.layerGroup().addTo(map);
    const routesGroup = L.layerGroup().addTo(map);

    const redrawContext = () => {
      contextGroup.eachLayer((layer) => {
        const candidate = layer as { redraw?: () => void };
        candidate.redraw?.();
      });
    };
    map.on('moveend zoomend resize', redrawContext);

    mapRef.current = map;
    stormRendererRef.current = stormRenderer;
    contextLayerRef.current = contextGroup;
    routesLayerRef.current = routesGroup;

    if (allCoords.length >= 2) {
      map.fitBounds(L.latLngBounds(allCoords), { padding: [32, 32], maxZoom: 17 });
    } else if (firstZone) {
      map.setView([firstZone.lat, firstZone.lng], 15);
    }

    const observer = new ResizeObserver(() => {
      map.invalidateSize();
      redrawContext();
    });
    observer.observe(containerRef.current);

    return () => {
      unsubscribePrefs();
      observer.disconnect();
      map.off('moveend zoomend resize', redrawContext);
      map.remove();
      mapRef.current = null;
      stormRendererRef.current = null;
      contextLayerRef.current = null;
      routesLayerRef.current = null;
    };
  }, []);

  // Dibujar zona dinámica en `replaySec`, zona inicial y baliza
  useEffect(() => {
    const contextGroup = contextLayerRef.current;
    if (!contextGroup) return;
    contextGroup.clearLayers();

    const firstZone = activeZones[0];
    if (firstZone) {
      L.circle([firstZone.lat, firstZone.lng], {
        radius: firstZone.radius,
        color: '#8B5CF6',
        weight: 1.5,
        dashArray: '6, 6',
        fill: false,
        interactive: false,
      }).addTo(contextGroup);
    }

    if (activeZones.length > 0) {
      const snap = evaluateStormAtElapsed(activeZones, replaySec);
      L.polygon(
        getStormMaskRings(snap.currentLat, snap.currentLng, snap.currentRadius, 72),
        {
          renderer: stormRendererRef.current ?? undefined,
          color: 'transparent',
          weight: 0,
          fillColor: '#6D28D9',
          fillOpacity: 0.24,
          interactive: false,
        }
      ).addTo(contextGroup);

      L.circle([snap.currentLat, snap.currentLng], {
        radius: snap.currentRadius,
        color: '#7C3AED',
        weight: 2.5,
        fill: false,
        interactive: false,
      }).addTo(contextGroup);
    }

    if (extractionBeacon) {
      L.circle([extractionBeacon.lat, extractionBeacon.lng], {
        radius: extractionBeacon.radiusM,
        color: '#059669',
        weight: 2,
        fillColor: '#059669',
        fillOpacity: 0.14,
        interactive: false,
      }).addTo(contextGroup);
    }
  }, [activeZones, extractionBeacon, replaySec]);

  // Dibujar trayectorias, cambios por eliminación/infección y cámara en `replaySec`
  useEffect(() => {
    const routesGroup = routesLayerRef.current;
    if (!routesGroup) return;
    routesGroup.clearLayers();

    const activeCoords: [number, number][] = [];
    let followTargetPt: { lat: number; lng: number } | null = null;

    for (const p of players) {
      if (hiddenIds[p.id]) continue;
      const route = recapRoutes[p.id];
      if (!route || route.points.length === 0) continue;

      const caughtTSec = playerEvents.caughtTSecMap[p.id];
      const infectTSec = playerEvents.infectTSecMap[p.id];
      const isEliminatedNow =
        typeof caughtTSec === 'number' && replaySec >= caughtTSec;
      const isInfectedNow =
        typeof infectTSec === 'number' && replaySec >= infectTSec;

      const sampleT = isEliminatedNow ? caughtTSec : replaySec;
      const visiblePts = getPointsAtTime(route.points, sampleT);
      if (visiblePts.length === 0) continue;

      const finalRole = roles[p.id] ?? 'hider';
      const baseHiderColor = sanitizeHexColor(p.color, '#059669');
      const baseColor =
        finalRole === 'seeker' && !infectedMap[p.id]
          ? '#E11D48'
          : baseHiderColor;

      if (visiblePts.length >= 2) {
        const drawLeafletSegments = (
          pts: Array<{ lat: number; lng: number; hidden: boolean }>,
          color: string,
          forceDashed: boolean,
          baseOpacity: number
        ) => {
          const segments = groupPointsByHidden(pts);
          segments.forEach((seg) => {
            const segOpacity = seg.hidden
              ? Math.min(baseOpacity, 0.36)
              : baseOpacity;
            const segOutlineOpacity = seg.hidden ? 0.32 : isEliminatedNow ? 0.55 : 0.85;
            L.polyline(
              seg.points.map((pt) => [pt.lat, pt.lng] as [number, number]),
              {
                color: '#ffffff',
                weight: 6.5,
                opacity: segOutlineOpacity,
                interactive: false,
              }
            ).addTo(routesGroup);
            L.polyline(
              seg.points.map((pt) => [pt.lat, pt.lng] as [number, number]),
              {
                color,
                weight: 4,
                dashArray: forceDashed || seg.hidden ? '5, 6' : undefined,
                opacity: segOpacity,
                interactive: false,
              }
            ).addTo(routesGroup);
          });
        };

        if (isInfectedNow && typeof infectTSec === 'number') {
          const prePts = getPointsAtTime(route.points, infectTSec);
          const postRaw = route.points
            .filter((pt) => pt.tSec > infectTSec && pt.tSec <= sampleT)
            .map((pt) => ({
              lat: pt.lat,
              lng: pt.lng,
              hidden: Boolean(pt.hidden),
            }));
          const postPts = [
            ...(prePts.length > 0 ? [prePts[prePts.length - 1]] : []),
            ...postRaw,
            visiblePts[visiblePts.length - 1],
          ];
          drawLeafletSegments(prePts, baseHiderColor, false, 0.92);
          drawLeafletSegments(postPts, '#E11D48', true, 0.92);
        } else {
          drawLeafletSegments(
            visiblePts,
            isEliminatedNow ? '#64748B' : baseColor,
            isEliminatedNow,
            isEliminatedNow ? 0.72 : 0.92
          );
        }
      }

      // Punto de salida
      const startPt = visiblePts[0];
      L.circleMarker([startPt.lat, startPt.lng], {
        radius: 4.5,
        color: '#0F172A',
        weight: 1.5,
        fillColor: '#ffffff',
        fillOpacity: 1,
        interactive: false,
      }).addTo(routesGroup);

      const headPt = visiblePts[visiblePts.length - 1];
      const isHiddenNow = !isEliminatedNow && Boolean(headPt.hidden);
      if (!isEliminatedNow) {
        activeCoords.push([headPt.lat, headPt.lng]);
      }
      if (p.id === followPlayerId) {
        followTargetPt = headPt;
      }

      const activeAccent = isEliminatedNow
        ? '#475569'
        : isInfectedNow
        ? '#E11D48'
        : baseColor;

      // Onda de choque cuando muere o se infecta recientemente
      const eventT = isEliminatedNow
        ? caughtTSec!
        : isInfectedNow
        ? infectTSec!
        : null;
      if (eventT !== null && replaySec - eventT >= 0 && replaySec - eventT <= 2.4) {
        const waveRatio = (replaySec - eventT) / 2.4;
        L.circle([headPt.lat, headPt.lng], {
          radius: 14 + waveRatio * 48,
          color: isEliminatedNow ? '#EF4444' : '#F43F5E',
          weight: 2.5,
          opacity: Math.max(0.1, 1 - waveRatio),
          fill: false,
          interactive: false,
        }).addTo(routesGroup);
      }

      const safeName = escapeHtml(p.name);
      const safeEmoji = escapeHtml(p.emoji);
      const safePhoto = !isEliminatedNow
        ? sanitizeAvatarPhoto(playerCosmetics[p.id]?.avatarPhoto)
        : undefined;
      const statusBadge = isEliminatedNow
        ? '💀'
        : isInfectedNow
        ? '🧟'
        : safePhoto
        ? `<img src="${escapeHtml(safePhoto)}" alt="" style="width:100%;height:100%;object-fit:cover;display:block;" />`
        : safeEmoji;

      const markerOpacity = isHiddenNow ? '0.35' : isEliminatedNow ? '0.88' : '1';
      const markerBorderStyle = isHiddenNow ? 'dashed' : 'solid';

      const markerIcon = L.divIcon({
        className: 'baliza-recap-marker',
        html: `<div style="display:flex;flex-direction:column;align-items:center;transform:translate(-50%,-50%);opacity:${markerOpacity};">
          <div style="display:flex;align-items:center;justify-content:center;overflow:hidden;width:30px;height:30px;border-radius:10px;background:${
            isEliminatedNow ? '#09090B' : '#ffffff'
          };border:2.5px ${markerBorderStyle} #09090B;box-shadow:2px 2px 0 0 ${activeAccent};font-size:15px;">${statusBadge}</div>
          <span style="margin-top:3px;padding:1px 6px;border-radius:6px;background:#09090B;border:1.5px ${markerBorderStyle} ${activeAccent};color:#ffffff;font-size:9px;font-weight:800;white-space:nowrap;">${safeName}${
          isEliminatedNow ? ' · 💀' : isInfectedNow ? ' · 🧟' : ''
        }</span>
        </div>`,
        iconSize: [0, 0],
        iconAnchor: [0, 0],
      });

      L.marker([headPt.lat, headPt.lng], {
        icon: markerIcon,
        interactive: false,
      }).addTo(routesGroup);
    }

    const map = mapRef.current;
    if (map && cameraMode !== 'full') {
      if (cameraMode === 'follow_player' && followTargetPt) {
        map.setView([followTargetPt.lat, followTargetPt.lng], Math.max(map.getZoom(), 16), {
          animate: false,
        });
      } else if (cameraMode === 'follow_zone' && activeZones.length > 0) {
        const snap = evaluateStormAtElapsed(activeZones, replaySec);
        const zoneBounds = L.latLng(snap.currentLat, snap.currentLng).toBounds(
          Math.max(160, snap.currentRadius * 2.35)
        );
        map.fitBounds(zoneBounds, { animate: false, padding: [24, 24], maxZoom: 17 });
      } else if (cameraMode === 'fit_players' && activeCoords.length > 0) {
        if (activeCoords.length === 1) {
          map.setView(activeCoords[0], Math.max(map.getZoom(), 16), { animate: false });
        } else {
          map.fitBounds(L.latLngBounds(activeCoords), {
            animate: false,
            padding: [34, 34],
            maxZoom: 17,
          });
        }
      }
    }
  }, [
    players,
    recapRoutes,
    hiddenIds,
    replaySec,
    roles,
    infectedMap,
    playerEvents,
    playerCosmetics,
    cameraMode,
    followPlayerId,
    activeZones,
  ]);

  const activeBannerEvent = useMemo(() => {
    const recent = playerEvents.timeline.filter(
      (ev) => replaySec >= ev.tSec && replaySec - ev.tSec <= 2.6
    );
    return recent.length > 0 ? recent[recent.length - 1] : null;
  }, [playerEvents.timeline, replaySec]);

  const anyRoutesExist = useMemo(
    () =>
      Object.values(recapRoutes).some((route) => route.points.length > 0),
    [recapRoutes]
  );

  const togglePlayer = (id: string) => {
    setHiddenIds((prev) => ({
      ...prev,
      [id]: !prev[id],
    }));
  };

  const handleFitAll = () => {
    setCameraMode('full');
    const map = mapRef.current;
    if (!map) return;
    const coords: [number, number][] = [];
    players.forEach((p) => {
      if (hiddenIds[p.id]) return;
      recapRoutes[p.id]?.points.forEach((pt) => coords.push([pt.lat, pt.lng]));
    });
    if (coords.length >= 2) {
      map.fitBounds(L.latLngBounds(coords), { padding: [32, 32], maxZoom: 17 });
    } else if (coords.length === 1) {
      map.setView(coords[0], 16);
    }
  };

  const handleExportVideo = async () => {
    if (exportProgress !== null) return;
    setExportError(null);

    if (
      typeof MediaRecorder === 'undefined' ||
      typeof HTMLCanvasElement.prototype.captureStream !== 'function'
    ) {
      setExportError('Tu navegador no admite grabación de vídeo WebM.');
      return;
    }

    const canvas = document.createElement('canvas');
    const SIZE = 720;
    canvas.width = SIZE;
    canvas.height = SIZE;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    setExportProgress(1);

    // Calcular caja delimitadora completa (rutas + zonas + baliza)
    let minLat = Infinity;
    let maxLat = -Infinity;
    let minLng = Infinity;
    let maxLng = -Infinity;

    const expandPoint = (lat: number, lng: number) => {
      if (lat < minLat) minLat = lat;
      if (lat > maxLat) maxLat = lat;
      if (lng < minLng) minLng = lng;
      if (lng > maxLng) maxLng = lng;
    };

    players.forEach((p) => {
      if (hiddenIds[p.id]) return;
      recapRoutes[p.id]?.points.forEach((pt) => expandPoint(pt.lat, pt.lng));
    });

    if (extractionBeacon) {
      expandPoint(extractionBeacon.lat, extractionBeacon.lng);
    }

    const firstZone = activeZones[0];
    if (!Number.isFinite(minLat) && firstZone) {
      expandPoint(firstZone.lat - 0.003, firstZone.lng - 0.003);
      expandPoint(firstZone.lat + 0.003, firstZone.lng + 0.003);
    }
    if (firstZone) {
      const dLat = (firstZone.radius / 111320) * 0.85;
      const dLng =
        dLat / Math.max(0.2, Math.cos((firstZone.lat * Math.PI) / 180));
      expandPoint(firstZone.lat - dLat, firstZone.lng - dLng);
      expandPoint(firstZone.lat + dLat, firstZone.lng + dLng);
    }

    if (!Number.isFinite(minLat)) {
      expandPoint(VALENCIA_CENTER.lat - 0.003, VALENCIA_CENTER.lng - 0.003);
      expandPoint(VALENCIA_CENTER.lat + 0.003, VALENCIA_CENTER.lng + 0.003);
    }

    const spanLat = Math.max(0.0014, maxLat - minLat);
    const spanLng = Math.max(0.0014, maxLng - minLng);
    const padLat = spanLat * 0.16;
    const padLng = spanLng * 0.16;

    const fullBounds: LatLngBoundsBox = {
      minLat: minLat - padLat,
      maxLat: maxLat + padLat,
      minLng: minLng - padLng,
      maxLng: maxLng + padLng,
    };

    // Mapa base maestro ligeramente ampliado para recortar cámaras dinámicas con nitidez
    const masterBounds: LatLngBoundsBox = {
      minLat: fullBounds.minLat - spanLat * 0.18,
      maxLat: fullBounds.maxLat + spanLat * 0.18,
      minLng: fullBounds.minLng - spanLng * 0.18,
      maxLng: fullBounds.maxLng + spanLng * 0.18,
    };

    const mapRect = {
      left: 16,
      top: 66,
      width: SIZE - 32,
      height: SIZE - 110,
    };

    const MASTER_SIZE = 1280;
    const masterViewport = createMercatorViewport(masterBounds, {
      left: 0,
      top: 0,
      width: MASTER_SIZE,
      height: MASTER_SIZE,
    });

    const tileSpec = getMapTileSpec(loadPreferences().mapStyle);
    const { canvas: masterMapCanvas } = await renderStaticBaseMapCanvas({
      size: MASTER_SIZE,
      viewport: masterViewport,
      tileUrlTemplate: tileSpec.url,
    });

    const computeFrameBounds = (tSec: number): LatLngBoundsBox => {
      if (cameraMode === 'follow_zone' && activeZones.length > 0) {
        const snap = evaluateStormAtElapsed(activeZones, tSec);
        const r = Math.max(70, snap.currentRadius * 1.32);
        const dLat = r / 111320;
        const dLng = dLat / Math.max(0.2, Math.cos((snap.currentLat * Math.PI) / 180));
        return {
          minLat: snap.currentLat - dLat,
          maxLat: snap.currentLat + dLat,
          minLng: snap.currentLng - dLng,
          maxLng: snap.currentLng + dLng,
        };
      }

      if (cameraMode === 'follow_player') {
        const target =
          players.find((p) => p.id === followPlayerId && !hiddenIds[p.id]) ??
          players.find((p) => !hiddenIds[p.id]);
        const route = target ? recapRoutes[target.id] : undefined;
        if (target && route && route.points.length > 0) {
          const caughtT = playerEvents.caughtTSecMap[target.id];
          const sampleT =
            typeof caughtT === 'number' && tSec >= caughtT ? caughtT : tSec;
          const pts = getPointsAtTime(route.points, sampleT);
          const head = pts[pts.length - 1] ?? route.points[0];
          const dLat = 0.0014;
          const dLng = dLat / Math.max(0.2, Math.cos((head.lat * Math.PI) / 180));
          return {
            minLat: head.lat - dLat,
            maxLat: head.lat + dLat,
            minLng: head.lng - dLng,
            maxLng: head.lng + dLng,
          };
        }
      }

      if (cameraMode === 'fit_players') {
        let pMinLat = Infinity;
        let pMaxLat = -Infinity;
        let pMinLng = Infinity;
        let pMaxLng = -Infinity;
        players.forEach((p) => {
          if (hiddenIds[p.id]) return;
          const route = recapRoutes[p.id];
          if (!route || route.points.length === 0) return;
          const caughtT = playerEvents.caughtTSecMap[p.id];
          if (typeof caughtT === 'number' && tSec >= caughtT + 1.5) return;
          const pts = getPointsAtTime(route.points, tSec);
          const head = pts[pts.length - 1];
          if (!head) return;
          if (head.lat < pMinLat) pMinLat = head.lat;
          if (head.lat > pMaxLat) pMaxLat = head.lat;
          if (head.lng < pMinLng) pMinLng = head.lng;
          if (head.lng > pMaxLng) pMaxLng = head.lng;
        });
        if (Number.isFinite(pMinLat)) {
          const sLat = Math.max(0.0012, pMaxLat - pMinLat);
          const sLng = Math.max(0.0012, pMaxLng - pMinLng);
          return {
            minLat: pMinLat - sLat * 0.35,
            maxLat: pMaxLat + sLat * 0.35,
            minLng: pMinLng - sLng * 0.35,
            maxLng: pMaxLng + sLng * 0.35,
          };
        }
      }

      return fullBounds;
    };

    const mimeCandidates = [
      'video/webm;codecs=vp9',
      'video/webm;codecs=vp8',
      'video/webm',
      'video/mp4',
    ];
    const mimeType =
      mimeCandidates.find((m) => MediaRecorder.isTypeSupported(m)) || '';

    const stream = canvas.captureStream(30);
    const recorder = mimeType
      ? new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 2_500_000 })
      : new MediaRecorder(stream);
    const chunks: Blob[] = [];
    recorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) chunks.push(ev.data);
    };

    const finishedPromise = new Promise<Blob>((resolve) => {
      recorder.onstop = () => {
        resolve(
          new Blob(chunks, {
            type: mimeType || 'video/webm',
          })
        );
      };
    });

    const totalFrames = 180; // ~6 segundos a 30 fps
    const frameIntervalMs = 33;
    let smoothedBox: LatLngBoundsBox = computeFrameBounds(0);

    const drawReplayFrame = (tSec: number) => {
      const targetBox = computeFrameBounds(tSec);
      const lerp = cameraMode === 'full' ? 1 : 0.22;
      smoothedBox = {
        minLat: smoothedBox.minLat + (targetBox.minLat - smoothedBox.minLat) * lerp,
        maxLat: smoothedBox.maxLat + (targetBox.maxLat - smoothedBox.maxLat) * lerp,
        minLng: smoothedBox.minLng + (targetBox.minLng - smoothedBox.minLng) * lerp,
        maxLng: smoothedBox.maxLng + (targetBox.maxLng - smoothedBox.maxLng) * lerp,
      };

      const frameViewport = createMercatorViewport(smoothedBox, mapRect);
      const { project, metersToPx } = frameViewport;

      // Fondo base recortado desde el mapa maestro
      drawBaseMapSlice(ctx, masterMapCanvas, masterViewport, frameViewport);

      // Todo el contenido cartográfico recortado dentro del marco del mapa
      ctx.save();
      ctx.beginPath();
      ctx.rect(mapRect.left, mapRect.top, mapRect.width, mapRect.height);
      ctx.clip();

      // Zona inicial discontinua
      if (firstZone) {
        const p0 = project(firstZone.lat, firstZone.lng);
        const r0 = metersToPx(firstZone.radius, firstZone.lat);
        ctx.save();
        ctx.setLineDash([7, 6]);
        ctx.strokeStyle = 'rgba(109, 40, 217, 0.55)';
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.arc(p0.x, p0.y, r0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      // Zona actual: sombreado EXTERIOR (tormenta morada por fuera, zona segura limpia por dentro)
      if (activeZones.length > 0) {
        const snap = evaluateStormAtElapsed(activeZones, tSec);
        const pc = project(snap.currentLat, snap.currentLng);
        const rc = metersToPx(snap.currentRadius, snap.currentLat);

        ctx.save();
        ctx.fillStyle = 'rgba(109, 40, 217, 0.30)';
        ctx.beginPath();
        ctx.rect(mapRect.left, mapRect.top, mapRect.width, mapRect.height);
        ctx.arc(pc.x, pc.y, rc, 0, Math.PI * 2, true);
        ctx.fill('evenodd');
        ctx.restore();

        ctx.save();
        ctx.strokeStyle = '#7C3AED';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(pc.x, pc.y, rc, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      if (extractionBeacon) {
        const pb = project(extractionBeacon.lat, extractionBeacon.lng);
        const rb = metersToPx(extractionBeacon.radiusM, extractionBeacon.lat);
        ctx.save();
        ctx.fillStyle = 'rgba(16, 185, 129, 0.25)';
        ctx.strokeStyle = '#059669';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(pb.x, pb.y, rb, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.font = '18px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('🚩', pb.x, pb.y);
        ctx.restore();
      }

      // Rutas y avatares con transiciones de eliminación / infección
      players.forEach((p) => {
        if (hiddenIds[p.id]) return;
        const route = recapRoutes[p.id];
        if (!route || route.points.length === 0) return;

        const caughtT = playerEvents.caughtTSecMap[p.id];
        const infectT = playerEvents.infectTSecMap[p.id];
        const isEliminatedNow = typeof caughtT === 'number' && tSec >= caughtT;
        const isInfectedNow = typeof infectT === 'number' && tSec >= infectT;
        const sampleT = isEliminatedNow ? caughtT : tSec;

        const visiblePts = getPointsAtTime(route.points, sampleT);
        if (visiblePts.length === 0) return;

        const finalRole = roles[p.id] ?? 'hider';
        const baseHiderColor = sanitizeHexColor(p.color, '#10B981');
        const baseColor =
          finalRole === 'seeker' && !infectedMap[p.id] ? '#F43F5E' : baseHiderColor;

        const drawStrokeSegment = (
          pts: Array<{ lat: number; lng: number }>,
          color: string,
          dashed: boolean,
          alpha = 1
        ) => {
          if (pts.length < 2) return;
          ctx.save();
          ctx.globalAlpha = alpha;
          ctx.lineCap = 'round';
          ctx.lineJoin = 'round';
          if (dashed) ctx.setLineDash([7, 6]);
          ctx.strokeStyle = 'rgba(15, 23, 42, 0.8)';
          ctx.lineWidth = 7.2;
          ctx.beginPath();
          pts.forEach((pt, idx) => {
            const c = project(pt.lat, pt.lng);
            if (idx === 0) ctx.moveTo(c.x, c.y);
            else ctx.lineTo(c.x, c.y);
          });
          ctx.stroke();
          ctx.strokeStyle = color;
          ctx.lineWidth = 4.2;
          ctx.stroke();
          ctx.restore();
        };

        const drawSegmentedCanvas = (
          pts: Array<{ lat: number; lng: number; hidden: boolean }>,
          color: string,
          forceDashed: boolean,
          baseAlpha: number
        ) => {
          groupPointsByHidden(pts).forEach((seg) => {
            drawStrokeSegment(
              seg.points,
              color,
              forceDashed || seg.hidden,
              seg.hidden ? Math.min(baseAlpha, 0.35) : baseAlpha
            );
          });
        };

        if (isInfectedNow && typeof infectT === 'number') {
          const prePts = getPointsAtTime(route.points, infectT);
          const postRaw = route.points
            .filter((pt) => pt.tSec > infectT && pt.tSec <= sampleT)
            .map((pt) => ({
              lat: pt.lat,
              lng: pt.lng,
              hidden: Boolean(pt.hidden),
            }));
          const postPts = [
            ...(prePts.length > 0 ? [prePts[prePts.length - 1]] : []),
            ...postRaw,
            visiblePts[visiblePts.length - 1],
          ];
          drawSegmentedCanvas(prePts, baseHiderColor, false, 1);
          drawSegmentedCanvas(postPts, '#F43F5E', true, 1);
        } else {
          drawSegmentedCanvas(
            visiblePts,
            isEliminatedNow ? '#64748B' : baseColor,
            isEliminatedNow,
            isEliminatedNow ? 0.65 : 1
          );
        }

        const head = visiblePts[visiblePts.length - 1];
        const isHiddenNow = !isEliminatedNow && Boolean(head.hidden);
        const hc = project(head.lat, head.lng);
        const accent = isEliminatedNow
          ? '#64748B'
          : isInfectedNow
          ? '#F43F5E'
          : baseColor;

        // Onda expansiva en el instante de eliminación o infección
        const eventT = isEliminatedNow
          ? caughtT!
          : isInfectedNow
          ? infectT!
          : null;
        if (eventT !== null && tSec - eventT >= 0 && tSec - eventT <= 2.4) {
          const ratio = (tSec - eventT) / 2.4;
          ctx.save();
          ctx.strokeStyle = isEliminatedNow
            ? `rgba(239, 68, 68, ${Math.max(0.05, 1 - ratio)})`
            : `rgba(244, 63, 94, ${Math.max(0.05, 1 - ratio)})`;
          ctx.lineWidth = 3.5;
          ctx.beginPath();
          ctx.arc(hc.x, hc.y, 18 + ratio * 38, 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();
        }

        ctx.save();
        ctx.globalAlpha = isHiddenNow ? 0.35 : isEliminatedNow ? 0.88 : 1;
        if (isHiddenNow) {
          ctx.setLineDash([4, 3]);
        }
        ctx.fillStyle = isEliminatedNow ? '#09090B' : '#0F172A';
        ctx.strokeStyle = accent;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(hc.x, hc.y, 16, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.setLineDash([]);

        ctx.font = '16px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(
          isEliminatedNow ? '💀' : isInfectedNow ? '🧟' : p.emoji,
          hc.x,
          hc.y + 1
        );

        const labelText = isEliminatedNow
          ? `${p.name} 💀`
          : isInfectedNow
          ? `${p.name} 🧟`
          : p.name;
        ctx.font = 'bold 11px sans-serif';
        const labelW = Math.max(40, ctx.measureText(labelText).width + 12);
        const labelX = hc.x - labelW / 2;
        const labelY = hc.y + 19;
        ctx.fillStyle = 'rgba(15, 23, 42, 0.9)';
        ctx.fillRect(labelX, labelY, labelW, 16);
        ctx.fillStyle = isEliminatedNow ? '#CBD5E1' : '#FFFFFF';
        ctx.fillText(labelText, hc.x, labelY + 8.5);
        ctx.restore();
      });

      // Banner de evento activo (eliminado o infectado) en el vídeo
      const recentEvs = playerEvents.timeline.filter(
        (ev) => tSec >= ev.tSec && tSec - ev.tSec <= 2.6
      );
      if (recentEvs.length > 0) {
        const latestEv = recentEvs[recentEvs.length - 1];
        const bannerText =
          latestEv.kind === 'caught'
            ? `💀 ${latestEv.playerName} ELIMINADO`
            : `🧟 ${latestEv.playerName} INFECTADO`;
        ctx.save();
        ctx.font = 'bold 13px sans-serif';
        const bw = Math.min(mapRect.width - 32, ctx.measureText(bannerText).width + 28);
        const bx = mapRect.left + (mapRect.width - bw) / 2;
        const by = mapRect.top + 12;
        ctx.fillStyle =
          latestEv.kind === 'caught'
            ? 'rgba(15, 23, 42, 0.92)'
            : 'rgba(190, 18, 60, 0.92)';
        ctx.fillRect(bx, by, bw, 28);
        ctx.strokeStyle = latestEv.kind === 'caught' ? '#EF4444' : '#FDA4AF';
        ctx.lineWidth = 2;
        ctx.strokeRect(bx, by, bw, 28);
        ctx.fillStyle = '#FFFFFF';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(bannerText, mapRect.left + mapRect.width / 2, by + 14);
        ctx.restore();
      }

      ctx.restore();

      // Borde del marco del mapa
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.35)';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(mapRect.left, mapRect.top, mapRect.width, mapRect.height);

      // Barra superior del vídeo
      ctx.fillStyle = '#0F172A';
      ctx.fillRect(0, 0, SIZE, 58);
      ctx.fillStyle = '#10B981';
      ctx.fillRect(0, 56, SIZE, 2);

      ctx.fillStyle = '#FFFFFF';
      ctx.font = 'bold 18px sans-serif';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText('BALIZA · RECORRIDO DE PARTIDA', 24, 29);

      ctx.fillStyle = '#34D399';
      ctx.font = 'bold 16px monospace';
      ctx.textAlign = 'right';
      ctx.fillText(
        `${formatDurationSec(tSec)} / ${formatDurationSec(maxTimelineSec)}`,
        SIZE - 24,
        29
      );

      // Pie de página
      ctx.fillStyle = 'rgba(15, 23, 42, 0.94)';
      ctx.fillRect(0, SIZE - 34, SIZE, 34);
      ctx.fillStyle = '#CBD5E1';
      ctx.font = '12px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(
        `Jugadores: ${players.length} · 💀 Eliminado · 🧟 Infectado · 👻 Transparente = No visible`,
        SIZE / 2,
        SIZE - 17
      );
    };

    try {
      drawReplayFrame(0);
      recorder.start(120);

      for (let f = 0; f <= totalFrames; f++) {
        const progress = f / totalFrames;
        const tSec = progress * maxTimelineSec;
        drawReplayFrame(tSec);
        setExportProgress(Math.max(1, Math.round(progress * 100)));
        await new Promise((r) => window.setTimeout(r, frameIntervalMs));
      }

      // Mantener el fotograma final medio segundo
      drawReplayFrame(maxTimelineSec);
      await new Promise((r) => window.setTimeout(r, 450));
      recorder.stop();

      const blob = await finishedPromise;
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      const ext = mimeType.includes('mp4') ? 'mp4' : 'webm';
      link.href = url;
      link.download = `baliza-recorrido-${Date.now()}.${ext}`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
    } catch {
      setExportError('No se pudo generar el vídeo de la partida.');
      try {
        recorder.stop();
      } catch {
        // Ignorar
      }
    } finally {
      setExportProgress(null);
    }
  };

  return (
    <div className="space-y-3">
      {/* Mapa de rutas */}
      <div className="relative overflow-hidden rounded-2xl border border-slate-200 bg-slate-50">
        <div
          ref={containerRef}
          className="h-[240px] sm:h-[280px] w-full"
          aria-label="Mapa con el recorrido de cada jugador"
        />
        {!anyRoutesExist && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-slate-900/20 p-4 text-center">
            <p className="rounded-xl bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 shadow-sm">
              No se registraron posiciones GPS en esta partida.
            </p>
          </div>
        )}
        {activeBannerEvent && (
          <div className="pointer-events-none absolute left-1/2 top-2.5 z-[400] -translate-x-1/2">
            <span
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-extrabold text-white shadow-md whitespace-nowrap ${
                activeBannerEvent.kind === 'caught'
                  ? 'border-rose-400 bg-slate-950/95'
                  : 'border-rose-300 bg-rose-700/95'
              }`}
            >
              {activeBannerEvent.kind === 'caught'
                ? `💀 ${activeBannerEvent.playerName} ELIMINADO`
                : `🧟 ${activeBannerEvent.playerName} INFECTADO`}
            </span>
          </div>
        )}
        <button
          type="button"
          onClick={handleFitAll}
          className="absolute right-2.5 top-2.5 z-[400] rounded-xl border border-slate-200 bg-white/95 px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 shadow-sm hover:bg-white"
        >
          Ajustar zoom
        </button>
      </div>

      {/* Selector de cámara para replay y exportación de vídeo */}
      {anyRoutesExist && (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: 'full', label: '🗺️ Completo' },
                { id: 'follow_player', label: '🎯 Seguir jugador' },
                { id: 'follow_zone', label: '🟣 Seguir zona' },
                { id: 'fit_players', label: '👥 Encuadrar jugadores' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setCameraMode(opt.id)}
                className={`min-h-[30px] rounded-lg border px-2.5 text-[11px] font-semibold transition-colors ${
                  cameraMode === opt.id
                    ? 'border-slate-900 bg-slate-900 text-white'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                {opt.label}
              </button>
            ))}

            {cameraMode === 'follow_player' && players.length > 0 && (
              <select
                value={followPlayerId}
                onChange={(e) => setFollowPlayerId(e.target.value)}
                aria-label="Jugador a seguir en la cámara"
                className="min-h-[30px] rounded-lg border border-slate-200 bg-white px-2 text-[11px] font-semibold text-slate-800"
              >
                {players.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.emoji} {p.name}
                  </option>
                ))}
              </select>
            )}
          </div>

          <div className="flex items-center gap-2.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2">
            <button
              type="button"
              onClick={() => {
                if (!isPlaying && replaySec >= maxTimelineSec - 0.1) {
                  setReplaySec(0);
                }
                setIsPlaying((prev) => !prev);
              }}
              aria-label={isPlaying ? 'Pausar repetición' : 'Reproducir movimientos'}
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-emerald-600 text-white hover:bg-emerald-700"
            >
              {isPlaying ? (
                <Pause className="h-4 w-4" />
              ) : (
                <Play className="h-4 w-4" />
              )}
            </button>

            <input
              type="range"
              min={0}
              max={maxTimelineSec}
              step={0.5}
              value={Math.min(maxTimelineSec, replaySec)}
              onChange={(e) => {
                setIsPlaying(false);
                setReplaySec(Number(e.target.value));
              }}
              aria-label="Línea de tiempo de la partida"
              className="h-1.5 w-full flex-1 accent-emerald-600 cursor-pointer"
            />

            <span className="font-mono text-[11px] font-semibold tabular-nums text-slate-600 shrink-0">
              {formatDurationSec(replaySec)}
            </span>

            <button
              type="button"
              onClick={() =>
                setPlaySpeed((prev) => (prev === 1 ? 4 : prev === 4 ? 10 : 1))
              }
              className="h-7 rounded-lg border border-slate-200 bg-white px-2 font-mono text-[11px] font-semibold text-slate-700 shrink-0 hover:bg-slate-100"
            >
              {playSpeed}x
            </button>

            <button
              type="button"
              onClick={() => {
                setIsPlaying(false);
                setReplaySec(maxTimelineSec);
              }}
              title="Ver ruta completa"
              aria-label="Ver ruta completa"
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-100"
            >
              <RotateCcw className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              disabled={exportProgress !== null}
              onClick={() => void handleExportVideo()}
              className="inline-flex min-h-[38px] items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-60"
            >
              {exportProgress !== null ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-emerald-600" aria-hidden="true" />
                  <span>Generando vídeo ({exportProgress}%)...</span>
                </>
              ) : (
                <>
                  <Film className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                  <span>Guardar vídeo del mapa</span>
                </>
              )}
            </button>
            {exportError && (
              <span className="text-[11px] font-medium text-rose-600">
                {exportError}
              </span>
            )}
          </div>
        </div>
      )}

      {/* Jugadores y distancia */}
      <div className="space-y-2 max-h-[24vh] overflow-y-auto pr-1">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-medium text-slate-500">
          <p className="flex items-center gap-1.5">
            <Footprints className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
            <span>Toca un jugador para ocultar o mostrar su ruta</span>
          </p>
          <span className="text-[11px] text-slate-400">
            👻 Transparente = no visible
          </span>
        </div>

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {players.map((p) => {
            const route = recapRoutes[p.id];
            const distM = route?.totalMeters ?? 0;
            const role = roles[p.id] ?? 'hider';
            const lineColor =
              role === 'seeker' ? '#E11D48' : sanitizeHexColor(p.color, '#059669');
            const isHidden = Boolean(hiddenIds[p.id]);
            const caught = caughtMap[p.id];

            return (
              <button
                key={p.id}
                type="button"
                onClick={() => togglePlayer(p.id)}
                className={`flex items-center justify-between gap-2 rounded-xl border border-slate-200 px-3 py-2 text-left transition-opacity ${
                  isHidden
                    ? 'bg-slate-50 opacity-45'
                    : 'bg-white hover:bg-slate-50'
                }`}
              >
                <div className="flex min-w-0 items-center gap-2">
                  <span
                    className="h-2.5 w-2.5 shrink-0 rounded-full"
                    style={{ backgroundColor: lineColor }}
                  />
                  <PlayerAvatar
                    emoji={p.emoji}
                    color={p.color}
                    size="sm"
                    name={p.name}
                    eliminated={Boolean(caught)}
                    photoUrl={playerCosmetics[p.id]?.avatarPhoto}
                    avatarEffectId={playerCosmetics[p.id]?.avatarEffectId}
                    platinumAvatar={playerCosmetics[p.id]?.platinumAvatar}
                  />
                  <div className="min-w-0">
                    <p className="truncate text-xs font-semibold text-slate-900">
                      {p.name}
                    </p>
                    <p className="text-[11px] text-slate-500">
                      {role === 'seeker'
                        ? infectedMap[p.id]
                          ? 'Buscador (infectado)'
                          : 'Buscador'
                        : 'Fugitivo'}
                      {caught ? ' · 💀 Eliminado' : ''}
                    </p>
                  </div>
                </div>
                <span className="font-mono text-xs font-semibold tabular-nums text-slate-700 shrink-0">
                  {route && route.points.length > 0
                    ? formatDistanceMeters(distM)
                    : 'Sin GPS'}
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};
