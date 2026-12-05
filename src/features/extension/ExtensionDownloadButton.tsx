import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Icon } from '../../shared/ui/Icon';
import { loadPackageInfo } from './extensionDownload';
import { extensionSidebarState } from './extensionSidebarState';
import { useExtension } from './useExtension';
import './extension.css';
import { tx } from '../../i18n/tx';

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
        title={tx('Extensión conectada. Ver sus ajustes')}
        onClick={onClick}
      >
        <span className="status-dot" aria-hidden="true" />
        <span>
          {tx('Extensión conectada')}
          <small>{tx('v{{0}} · al día', { 0: state.version })}</small>
        </span>
      </Link>
    );

  return (
    <button
      type="button"
      className={`sidebar-download ${state.kind === 'connect' ? 'sidebar-download--warn' : ''}`}
      title={tx(state.title)}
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
        {tx(state.label)}
        <small>{tx(state.detail)}</small>
      </span>
    </button>
  );
}
