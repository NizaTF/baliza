export type ProjectExportFormat = 'txt' | 'md' | 'json';

export interface ProjectSourceEntry {
  path: string;
  content: string;
}

export function getFenceLanguageForPath(filePath: string): string {
  const lower = filePath.toLowerCase();
  if (lower.endsWith('.tsx')) return 'tsx';
  if (lower.endsWith('.ts')) return 'ts';
  if (lower.endsWith('.css')) return 'css';
  if (lower.endsWith('.json')) return 'json';
  if (lower.endsWith('.html')) return 'html';
  if (lower.endsWith('.sql')) return 'sql';
  if (lower.endsWith('.md')) return 'markdown';
  if (lower.endsWith('.rules')) return 'javascript';
  return 'text';
}

function getSafeFenceForContent(content: string): string {
  let maxBackticks = 2;
  const matches = content.match(/`{3,}/g);
  if (matches) {
    for (const m of matches) {
      if (m.length > maxBackticks) {
        maxBackticks = m.length;
      }
    }
  }
  return '`'.repeat(maxBackticks + 1);
}

export function formatProjectBundle(
  entries: ProjectSourceEntry[],
  format: ProjectExportFormat,
  exportedAtIso = new Date().toISOString()
): string {
  const sorted = [...entries].sort((a, b) => a.path.localeCompare(b.path));

  if (format === 'json') {
    return JSON.stringify(
      {
        project: 'Baliza',
        exportedAt: exportedAtIso,
        fileCount: sorted.length,
        note: 'Código fuente completo listo para importar como contexto en otro chat.',
        files: sorted,
      },
      null,
      2
    );
  }

  if (format === 'md') {
    const lines: string[] = [
      '# Baliza — Exportación completa del proyecto',
      '',
      `- Fecha: ${exportedAtIso}`,
      `- Archivos incluidos: ${sorted.length}`,
      '- Stack: React 19 + TypeScript + Vite + Tailwind CSS + Leaflet + Supabase/Local',
      '',
      '## Índice de archivos',
      ...sorted.map((f) => `- \`${f.path}\``),
      '',
    ];

    for (const file of sorted) {
      const lang = getFenceLanguageForPath(file.path);
      const fence = getSafeFenceForContent(file.content);
      lines.push(`## ${file.path}`);
      lines.push('');
      lines.push(`${fence}${lang}`);
      lines.push(file.content.replace(/\r\n/g, '\n').replace(/\n+$/, ''));
      lines.push(fence);
      lines.push('');
    }

    return lines.join('\n');
  }

  // Formato TXT universal
  const lines: string[] = [
    '====================================================================',
    'BALIZA — EXPORTACION COMPLETA DEL PROYECTO PARA CHAT',
    `Fecha: ${exportedAtIso}`,
    `Archivos: ${sorted.length}`,
    'Instruccion para el chat: Cada bloque inicia con "=== FILE: ruta ===".',
    '====================================================================',
    '',
    'INDICE DE ARCHIVOS:',
    ...sorted.map((f) => `- ${f.path}`),
    '',
  ];

  for (const file of sorted) {
    lines.push(`=== FILE: ${file.path} ===`);
    lines.push(file.content.replace(/\r\n/g, '\n').replace(/\n+$/, ''));
    lines.push(`=== END FILE: ${file.path} ===`);
    lines.push('');
  }

  return lines.join('\n');
}

export function getExportMimeAndExtension(format: ProjectExportFormat): {
  mimeType: string;
  extension: string;
  filename: string;
} {
  switch (format) {
    case 'md':
      return {
        mimeType: 'text/markdown;charset=utf-8',
        extension: 'md',
        filename: 'baliza-proyecto.md',
      };
    case 'json':
      return {
        mimeType: 'application/json;charset=utf-8',
        extension: 'json',
        filename: 'baliza-proyecto.json',
      };
    case 'txt':
    default:
      return {
        mimeType: 'text/plain;charset=utf-8',
        extension: 'txt',
        filename: 'baliza-proyecto.txt',
      };
  }
}
