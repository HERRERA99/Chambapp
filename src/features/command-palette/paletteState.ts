// Navigation state the command palette sends to a page so it opens something on arrival.
export type PaletteNavigationState = {
  /** Tasks: open the detail of this task. */
  abrirTarea?: string;
  /** Tasks: open the new-task form. */
  nuevaTarea?: true;
  /** Time entries: open the new-entry form. */
  nuevoParte?: true;
};

export function paletteState(state: unknown): PaletteNavigationState {
  return state && typeof state === 'object' ? (state as PaletteNavigationState) : {};
}
