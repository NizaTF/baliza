export const MAX_AVATAR_PHOTO_DATA_URL_LENGTH = 120_000;
const TARGET_AVATAR_SIZE_PX = 160;
const MAX_SOURCE_PREVIEW_PX = 1024;
const MAX_INPUT_FILE_BYTES = 35 * 1024 * 1024;

const SAFE_AVATAR_DATA_URL_RE =
  /^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/i;

const KNOWN_NON_IMAGE_EXT_RE =
  /\.(txt|pdf|doc|docx|xls|xlsx|ppt|pptx|zip|rar|7z|mp3|wav|ogg|m4a|mp4|mov|avi|mkv|webm|json|xml|html|js|ts|apk|exe)$/i;

export interface AvatarCropParams {
  zoom: number;
  offsetX: number; // -1..1 relative to max pan range
  offsetY: number; // -1..1 relative to max pan range
  rotationDeg: number; // 0 | 90 | 180 | 270
}

export interface LoadedAvatarSource {
  element: CanvasImageSource;
  width: number;
  height: number;
  cleanup: () => void;
}

export function sanitizeAvatarPhoto(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (
    trimmed.length === 0 ||
    trimmed.length > MAX_AVATAR_PHOTO_DATA_URL_LENGTH
  ) {
    return undefined;
  }
  if (!SAFE_AVATAR_DATA_URL_RE.test(trimmed)) {
    return undefined;
  }
  return trimmed;
}

export function isSupportedImageFile(file: File | null | undefined): boolean {
  if (!file) return false;
  const mime = (file.type || '').trim().toLowerCase();
  if (mime) {
    if (mime.startsWith('image/')) return true;
    // Algunos selectores de Android/Drive envían MIME genérico con fotos válidas
    if (mime === 'application/octet-stream' || mime === 'binary/octet-stream') {
      return !KNOWN_NON_IMAGE_EXT_RE.test(file.name || '');
    }
    return false;
  }
  // Sin MIME (común en gestores de archivos móviles): permitir salvo extensión no-imagen obvia
  return !KNOWN_NON_IMAGE_EXT_RE.test(file.name || '');
}

export function normalizeAvatarCrop(
  crop?: Partial<AvatarCropParams>
): AvatarCropParams {
  const zoomRaw =
    typeof crop?.zoom === 'number' && Number.isFinite(crop.zoom)
      ? crop.zoom
      : 1;
  const zoom = Math.min(3, Math.max(1, zoomRaw));
  const oxRaw =
    typeof crop?.offsetX === 'number' && Number.isFinite(crop.offsetX)
      ? crop.offsetX
      : 0;
  const oyRaw =
    typeof crop?.offsetY === 'number' && Number.isFinite(crop.offsetY)
      ? crop.offsetY
      : 0;
  const rotRaw =
    typeof crop?.rotationDeg === 'number' && Number.isFinite(crop.rotationDeg)
      ? crop.rotationDeg
      : 0;
  const normalizedRot = ((Math.round(rotRaw / 90) * 90) % 360 + 360) % 360;
  return {
    zoom,
    offsetX: Math.min(1, Math.max(-1, oxRaw)),
    offsetY: Math.min(1, Math.max(-1, oyRaw)),
    rotationDeg: normalizedRot,
  };
}

export function computeAvatarDrawMetrics(
  srcWidth: number,
  srcHeight: number,
  targetSizePx: number,
  crop?: Partial<AvatarCropParams>
): {
  drawWidth: number;
  drawHeight: number;
  shiftX: number;
  shiftY: number;
  rotationRad: number;
} {
  const { zoom, offsetX, offsetY, rotationDeg } = normalizeAvatarCrop(crop);
  const quarterTurn = rotationDeg === 90 || rotationDeg === 270;
  const effectiveW = quarterTurn ? srcHeight : srcWidth;
  const effectiveH = quarterTurn ? srcWidth : srcHeight;
  const baseScale = Math.max(
    targetSizePx / Math.max(1, effectiveW),
    targetSizePx / Math.max(1, effectiveH)
  );
  const scale = baseScale * zoom;
  const drawWidth = srcWidth * scale;
  const drawHeight = srcHeight * scale;
  const renderedW = effectiveW * scale;
  const renderedH = effectiveH * scale;
  const maxShiftX = Math.max(0, (renderedW - targetSizePx) / 2);
  const maxShiftY = Math.max(0, (renderedH - targetSizePx) / 2);

  return {
    drawWidth,
    drawHeight,
    shiftX: offsetX * maxShiftX,
    shiftY: offsetY * maxShiftY,
    rotationRad: (rotationDeg * Math.PI) / 180,
  };
}

function downscaleToIntermediateCanvas(
  source: CanvasImageSource,
  width: number,
  height: number,
  mirrorHorizontal = false
): { canvas: HTMLCanvasElement; width: number; height: number } {
  const maxDim = Math.max(width, height);
  const scale =
    maxDim > MAX_SOURCE_PREVIEW_PX ? MAX_SOURCE_PREVIEW_PX / maxDim : 1;
  const outW = Math.max(1, Math.round(width * scale));
  const outH = Math.max(1, Math.round(height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('No se pudo inicializar el lienzo para la foto.');
  }
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  if (mirrorHorizontal) {
    ctx.translate(outW, 0);
    ctx.scale(-1, 1);
  }
  ctx.drawImage(source, 0, 0, outW, outH);
  return { canvas, width: outW, height: outH };
}

export function createAvatarSourceFromVideo(
  video: HTMLVideoElement,
  mirrorHorizontal = false
): LoadedAvatarSource {
  const vw = video.videoWidth || video.clientWidth;
  const vh = video.videoHeight || video.clientHeight;
  if (vw <= 0 || vh <= 0) {
    throw new Error('La cámara aún no tiene imagen lista.');
  }
  const scaled = downscaleToIntermediateCanvas(video, vw, vh, mirrorHorizontal);
  return {
    element: scaled.canvas,
    width: scaled.width,
    height: scaled.height,
    cleanup: () => {
      scaled.canvas.width = 0;
      scaled.canvas.height = 0;
    },
  };
}

function drawCroppedSquareAvatarToCanvas(
  source: CanvasImageSource,
  width: number,
  height: number,
  sizePx: number,
  crop?: Partial<AvatarCropParams>
): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = sizePx;
  canvas.height = sizePx;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('No se pudo inicializar el lienzo para la foto.');
  }

  const metrics = computeAvatarDrawMetrics(width, height, sizePx, crop);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.save();
  ctx.translate(sizePx / 2 + metrics.shiftX, sizePx / 2 + metrics.shiftY);
  if (metrics.rotationRad !== 0) {
    ctx.rotate(metrics.rotationRad);
  }
  ctx.drawImage(
    source,
    -metrics.drawWidth / 2,
    -metrics.drawHeight / 2,
    metrics.drawWidth,
    metrics.drawHeight
  );
  ctx.restore();
  return canvas;
}

function encodeCanvasCompact(canvas: HTMLCanvasElement, quality: number): string {
  const webp = canvas.toDataURL('image/webp', quality);
  if (webp.startsWith('data:image/webp;base64,')) {
    const jpeg = canvas.toDataURL('image/jpeg', Math.min(0.88, quality + 0.04));
    return jpeg.length < webp.length ? jpeg : webp;
  }
  return canvas.toDataURL('image/jpeg', quality);
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('No se pudo leer la imagen seleccionada.'));
      }
    };
    reader.onerror = () => {
      reject(new Error('No se pudo leer la imagen seleccionada.'));
    };
    reader.readAsDataURL(file);
  });
}

function loadImageFromSrc(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () =>
      reject(new Error('No se pudo leer la imagen seleccionada.'));
    img.src = src;
  });
}

async function tryCreateOrientedBitmap(file: File): Promise<ImageBitmap | null> {
  if (typeof createImageBitmap !== 'function') return null;
  try {
    return await createImageBitmap(file, {
      imageOrientation: 'from-image',
    } as ImageBitmapOptions);
  } catch {
    try {
      return await createImageBitmap(file);
    } catch {
      return null;
    }
  }
}

export async function loadAvatarSourceImage(
  file: File
): Promise<LoadedAvatarSource> {
  if (!isSupportedImageFile(file)) {
    throw new Error('Ese archivo no parece una imagen válida.');
  }
  if (file.size === 0) {
    throw new Error('El archivo seleccionado está vacío.');
  }
  if (file.size > MAX_INPUT_FILE_BYTES) {
    throw new Error('La imagen pesa demasiado (máximo 35 MB).');
  }

  // 1. Intentar decodificación rápida por hardware con orientación EXIF y reescalado seguro
  const bitmap = await tryCreateOrientedBitmap(file);
  if (bitmap) {
    try {
      if (bitmap.width > 0 && bitmap.height > 0) {
        const scaled = downscaleToIntermediateCanvas(
          bitmap,
          bitmap.width,
          bitmap.height
        );
        return {
          element: scaled.canvas,
          width: scaled.width,
          height: scaled.height,
          cleanup: () => {
            scaled.canvas.width = 0;
            scaled.canvas.height = 0;
          },
        };
      }
    } catch {
      // Continuar al fallback con <img>
    } finally {
      bitmap.close();
    }
  }

  // 2. Fallback con ObjectURL -> HTMLImageElement
  let img: HTMLImageElement | null = null;
  let objectUrl: string | null = null;
  if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
    try {
      objectUrl = URL.createObjectURL(file);
      img = await loadImageFromSrc(objectUrl);
    } catch {
      img = null;
    } finally {
      if (objectUrl) {
        URL.revokeObjectURL(objectUrl);
        objectUrl = null;
      }
    }
  }

  // 3. Fallback con FileReader DataURL -> HTMLImageElement (útil en WebViews/iframes estrictos)
  if (!img) {
    const dataUrl = await readFileAsDataUrl(file);
    img = await loadImageFromSrc(dataUrl);
  }

  const width = img.naturalWidth || img.width;
  const height = img.naturalHeight || img.height;
  if (width <= 0 || height <= 0) {
    throw new Error('La imagen no tiene dimensiones válidas.');
  }

  const scaled = downscaleToIntermediateCanvas(img, width, height);
  return {
    element: scaled.canvas,
    width: scaled.width,
    height: scaled.height,
    cleanup: () => {
      scaled.canvas.width = 0;
      scaled.canvas.height = 0;
    },
  };
}

export function renderCroppedAvatarDataUrl(
  source: CanvasImageSource,
  width: number,
  height: number,
  crop?: Partial<AvatarCropParams>,
  targetSize = TARGET_AVATAR_SIZE_PX
): string {
  if (width <= 0 || height <= 0) {
    throw new Error('La imagen no tiene dimensiones válidas.');
  }

  const attempts: Array<{ size: number; quality: number }> = [
    { size: targetSize, quality: 0.82 },
    { size: targetSize, quality: 0.65 },
    { size: Math.min(targetSize, 128), quality: 0.56 },
    { size: Math.min(targetSize, 104), quality: 0.45 },
    { size: Math.min(targetSize, 88), quality: 0.36 },
  ];

  for (const attempt of attempts) {
    const canvas = drawCroppedSquareAvatarToCanvas(
      source,
      width,
      height,
      attempt.size,
      crop
    );
    const dataUrl = encodeCanvasCompact(canvas, attempt.quality);
    const clean = sanitizeAvatarPhoto(dataUrl);
    if (clean && clean.length <= MAX_AVATAR_PHOTO_DATA_URL_LENGTH) {
      return clean;
    }
  }

  throw new Error('No se pudo comprimir la foto. Prueba con otra imagen.');
}

export async function compressAvatarPhotoFile(
  file: File,
  targetSize = TARGET_AVATAR_SIZE_PX,
  crop?: Partial<AvatarCropParams>
): Promise<string> {
  const loadedSource = await loadAvatarSourceImage(file);
  try {
    return renderCroppedAvatarDataUrl(
      loadedSource.element,
      loadedSource.width,
      loadedSource.height,
      crop,
      targetSize
    );
  } finally {
    loadedSource.cleanup();
  }
}
