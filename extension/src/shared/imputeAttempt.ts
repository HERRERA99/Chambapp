// What the worker gives content/impute-runner.ts for one attempt, and what that script
// exposes in the page (see shared/imputeRecipe.ts).
import type { ImputeLine, ImputeRecipe } from './imputeRecipe';
import type { PagePattern } from './taskSites';

export type RecipeAttemptConfig = {
  attemptId: string;
  deadline: number;
  origin: string;
  page: PagePattern;
  /** taskPageKey of the task the line belongs to. */
  taskKey: string;
  line: ImputeLine;
  recipe: ImputeRecipe;
};

export type ImputePageApi = {
  start(config: RecipeAttemptConfig): boolean;
  cancel(): void;
  /** Times the description shows on the page once it settles; null when it cannot tell. */
  count(
    taskKey: string,
    page: PagePattern,
    description: string,
    deadline: number,
  ): Promise<number | null>;
};

declare global {
  // Set by content/impute-runner.ts in the extension's isolated world of the task tab.
  var __chambappImpute: ImputePageApi | undefined;
}

export {};
