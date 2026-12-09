import { createContext, useContext } from 'react';

export const TutorialContext = createContext<{ open: () => void } | null>(null);

/** Opens the tutorial again (null outside the workspace). */
export function useTutorial() {
  return useContext(TutorialContext);
}
