import { useCallback, useState } from 'react';
import { useWorkspace } from '../workspace/useWorkspace';
import { useCommand } from '../workspace/useCommand';
import { useAuth } from '../auth/useAuth';
import { rememberTutorialSeen, tutorialSeen } from './tutorialState';

/**
 * A tour shown once per account (kept in perfiles.preferencias[preference] and in this
 * browser) that can be opened again at any time. `enabled` holds the first showing back
 * until the place it explains is on screen.
 */
export function useSeenTour(preference: string, enabled = true) {
  const { data } = useWorkspace();
  const { user } = useAuth();
  const { run } = useCommand();
  // 'auto': shown only if this account has not seen it; then whatever the user chose.
  const [mode, setMode] = useState<'auto' | 'open' | 'closed'>('auto');
  const shown =
    mode === 'open' ||
    (mode === 'auto' &&
      enabled &&
      !!data &&
      !tutorialSeen(data.profile.preferencias, user?.id, undefined, preference));

  const close = useCallback(() => {
    setMode('closed');
    rememberTutorialSeen(user?.id, preference);
    if (!data || data.profile.preferencias[preference] === true) return;
    // Best effort: this browser already remembers it if the profile cannot be saved now.
    void run('editar_perfil', {
      version: data.profile.version,
      preferencias: { ...data.profile.preferencias, [preference]: true },
    }).catch(() => undefined);
  }, [data, preference, run, user]);

  const open = useCallback(() => setMode('open'), []);
  return { shown, open, close };
}
