import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Icon } from '../../shared/ui/Icon';
import { loadPackageInfo } from './extensionDownload';
import { extensionSidebarState } from './extensionSidebarState';
import { useExtension } from './useExtension';
import './extension.css';

/**
 * Sidebar entry for the browser extension. It only offers a download when there is
 * something to download: not installed, or installed in an older version. Installed and
 * connected, it becomes a quiet status line that opens Ajustes › Extensión.
 */
export function ExtensionDownloadButton({ onClick }: { onClick?: () => void }) {
  const extension = useExtension();
  const [latest, setLatest] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    void loadPackageInfo().then((info) => {
      if (alive) setLatest(info?.version ?? null);
    });
    return () => {
      alive = false;
    };
  }, []);
  const state = extensionSidebarState(extension, latest);

  if (state.kind === 'ok')
    return (
      <Link
        to="/ajustes#extension"
        className="sidebar-download sidebar-download--ok"
        title="Extensión conectada. Ver sus ajustes"
        onClick={onClick}
      >
        <span className="status-dot" aria-hidden="true" />
        <span>
          Extensión conectada
          <small>v{state.version} · al día</small>
        </span>
      </Link>
    );

  return (
    <button
      type="button"
      className={`sidebar-download ${state.kind === 'connect' ? 'sidebar-download--warn' : ''}`}
      title={state.title}
      onClick={() => {
        onClick?.();
        extension.openTutorial({ download: state.kind !== 'connect' });
      }}
    >
      <Icon
        name={
          state.kind === 'connect' ? 'unlock' : state.kind === 'update' ? 'refresh' : 'download'
        }
        size={15}
      />
      <span>
        {state.label}
        <small>{state.detail}</small>
      </span>
    </button>
  );
}
