import { createContext, useContext } from 'react';
import type { TimeEntry } from '../../domain/models';

export type TrackerState = {
  active: TimeEntry | null;
  elapsedSeconds: number;
  busy: boolean;
  pending: boolean;
  error: string | null;
  pausedTaskId: string | null;
  /** Task interrupted by «Me interrumpen», resumed by «Volver a …». */
  interruptedTaskId: string | null;
  /** Without task (null) the timer needs a description; the task is assigned later. */
  start: (taskId: string | null, startAt?: string, description?: string) => Promise<void>;
  stop: () => Promise<void>;
  pause: () => Promise<void>;
  resume: () => Promise<void>;
  /** Closes the current task as an entry and starts the timer on `taskId`. */
  interrupt: (taskId: string, description: string | null) => Promise<void>;
  returnFromInterruption: () => Promise<void>;
  retryPending: () => Promise<void>;
};

export const TrackerContext = createContext<TrackerState | null>(null);
export function useTracker() {
  const context = useContext(TrackerContext);
  if (!context) throw new Error('useTracker requiere TrackerProvider.');
  return context;
}
