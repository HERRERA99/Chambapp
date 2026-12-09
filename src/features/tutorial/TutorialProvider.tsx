import { useMemo } from 'react';
import type { ReactNode } from 'react';
import { TutorialContext } from './useTutorial';
import { Tutorial } from './Tutorial';
import { TUTORIAL_PREFERENCE } from './tutorialState';
import { useSeenTour } from './useSeenTour';

/**
 * Shows the tutorial the first time an account enters the workspace (after the initial
 * setup) and lets any page open it again (Settings, the command palette).
 */
export function TutorialProvider({ children }: { children: ReactNode }) {
  const { shown, open, close } = useSeenTour(TUTORIAL_PREFERENCE);
  const value = useMemo(() => ({ open }), [open]);
  return (
    <TutorialContext.Provider value={value}>
      {children}
      {shown ? <Tutorial onClose={close} /> : null}
    </TutorialContext.Provider>
  );
}
