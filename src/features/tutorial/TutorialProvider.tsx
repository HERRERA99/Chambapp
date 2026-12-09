import { useCallback, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { useWorkspace } from '../workspace/useWorkspace';
import { useCommand } from '../workspace/useCommand';
import { useAuth } from '../auth/useAuth';
import { TutorialContext } from './useTutorial';
import { Tutorial } from './Tutorial';
import { TUTORIAL_PREFERENCE, rememberTutorialSeen, tutorialSeen } from './tutorialState';

/**
 * Shows the tutorial the first time an account enters the workspace (after the initial
 * setup) and lets any page open it again (Settings, the command palette).
 */
export function TutorialProvider({ children }: { children: ReactNode }) {
  const { data } = useWorkspace();
  const { user } = useAuth();
  const { run } = useCommand();
  // 'auto': shown only if this account has not seen it; then whatever the user chose.
  const [mode, setMode] = useState<'auto' | 'open' | 'closed'>('auto');
  const shown =
    mode === 'open' ||
    (mode === 'auto' && !!data && !tutorialSeen(data.profile.preferencias, user?.id));

  const close = useCallback(() => {
    setMode('closed');
    rememberTutorialSeen(user?.id);
    if (!data || data.profile.preferencias[TUTORIAL_PREFERENCE] === true) return;
    // Best effort: this browser already remembers it if the profile cannot be saved now.
    void run('editar_perfil', {
      version: data.profile.version,
      preferencias: { ...data.profile.preferencias, [TUTORIAL_PREFERENCE]: true },
    }).catch(() => undefined);
  }, [data, run, user]);

  const value = useMemo(() => ({ open: () => setMode('open') }), []);
  return (
    <TutorialContext.Provider value={value}>
      {children}
      {shown ? <Tutorial onClose={close} /> : null}
    </TutorialContext.Provider>
  );
}
