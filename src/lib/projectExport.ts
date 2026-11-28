import {
  ProjectExportFormat,
  ProjectSourceEntry,
  formatProjectBundle,
  getExportMimeAndExtension,
} from './projectExportFormat';

export interface ProjectExportResult {
  fileCount: number;
  bytes: number;
  filename: string;
}

export async function collectLiveProjectFiles(): Promise<ProjectSourceEntry[]> {
  const mod = await import('virtual:baliza-project-export');
  const entries = Array.isArray(mod?.PROJECT_SOURCE_ENTRIES)
    ? mod.PROJECT_SOURCE_ENTRIES
    : [];
  return [...entries].sort((a, b) => a.path.localeCompare(b.path));
}

export async function buildProjectExportText(
  format: ProjectExportFormat
): Promise<{
  content: string;
  fileCount: number;
  bytes: number;
  filename: string;
  mimeType: string;
}> {
  const entries = await collectLiveProjectFiles();
  if (entries.length === 0) {
    throw new Error('No se encontraron archivos para exportar.');
  }
  const content = formatProjectBundle(entries, format);
  const meta = getExportMimeAndExtension(format);
  const bytes = new Blob([content], { type: meta.mimeType }).size;
  return {
    content,
    fileCount: entries.length,
    bytes,
    filename: meta.filename,
    mimeType: meta.mimeType,
  };
}

export async function exportProjectForChat(
  format: ProjectExportFormat
): Promise<ProjectExportResult> {
  const built = await buildProjectExportText(format);
  const blob = new Blob([built.content], { type: built.mimeType });
  const url = URL.createObjectURL(blob);

  try {
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = built.filename;
    anchor.rel = 'noopener';
    anchor.style.display = 'none';
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
  } finally {
    window.setTimeout(() => URL.revokeObjectURL(url), 4000);
  }

  return {
    fileCount: built.fileCount,
    bytes: built.bytes,
    filename: built.filename,
  };
}

export async function copyProjectForChat(
  format: ProjectExportFormat
): Promise<ProjectExportResult> {
  const built = await buildProjectExportText(format);
  if (!navigator.clipboard || typeof navigator.clipboard.writeText !== 'function') {
    throw new Error('Tu navegador no permite copiar archivos grandes al portapapeles.');
  }
  await navigator.clipboard.writeText(built.content);
  return {
    fileCount: built.fileCount,
    bytes: built.bytes,
    filename: built.filename,
  };
}
