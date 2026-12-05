import { tx } from '../../i18n/tx.ts';
// What the sidebar offers for the browser extension. Pure.

type Status = { available: boolean; connected: boolean; version: string | null };

export type ExtensionSidebarState =
  | { kind: 'ok'; version: string }
  | { kind: 'install' | 'update' | 'connect'; label: string; detail: string; title: string };

/** -1, 0 or 1 comparing dotted versions ("0.10.0" > "0.9.1"). */
export function compareVersions(a: string, b: string) {
  const pa = a.split('.').map((part) => Number(part) || 0);
  const pb = b.split('.').map((part) => Number(part) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i += 1) {
    const diff = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (diff) return Math.sign(diff);
  }
  return 0;
}

/**
 * - Not installed: download it.
 * - Installed but older than the published package: update it.
 * - Installed but signed out or with another account: connect it (no download).
 * - Installed, up to date and connected: just a status line.
 */
export function extensionSidebarState(
  status: Status,
  latest: string | null,
): ExtensionSidebarState {
  if (!status.available || !status.version)
    return {
      kind: 'install',
      label: tx('Descargar extensión'),
      detail: tx('Chrome, Edge y Firefox'),
      title: tx('Descargar la extensión de navegador y ver cómo instalarla'),
    };
  if (latest && compareVersions(status.version, latest) < 0)
    return {
      kind: 'update',
      label: tx('Actualizar extensión'),
      detail: `v${status.version} → v${latest}`,
      title: tx('Tienes la v{{0}}; descarga la v{{1}}', { 0: status.version, 1: latest }),
    };
  if (!status.connected)
    return {
      kind: 'connect',
      label: tx('Conectar extensión'),
      detail: `Instalada · v${status.version}`,
      title: tx('La extensión está instalada pero no ha iniciado sesión con esta cuenta'),
    };
  return { kind: 'ok', version: status.version };
}
