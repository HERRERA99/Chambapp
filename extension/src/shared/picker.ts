import type { FieldKey, FieldPick } from './taskSites';

/** What the worker gives the field picker when it opens it on a page. */
export type PickerConfig = {
  /** The page is the configured Odoo: every field is optional (Odoo is read anyway). */
  odoo: boolean;
  /** Name proposed for the app ("Jira", the saved one when configuring again). */
  name: string;
  /** Fields picked before on this site. */
  fields: Partial<Record<FieldKey, FieldPick>>;
};

/** What the picker sends back when the user saves. */
export type PickerResult = {
  name: string;
  fields: Partial<Record<FieldKey, FieldPick>>;
};

declare global {
  var __chambappPicker: ((config: PickerConfig) => void) | undefined;
  var __chambappPickerClose: (() => void) | undefined;
}
