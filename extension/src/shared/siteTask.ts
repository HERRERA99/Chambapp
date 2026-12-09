// Reads a task from a page of an app the user configured (Jira, another Odoo, any web app)
// with the fields they picked. See shared/taskSites.ts and content/field-picker.ts.
import { MAX_TASK_DESCRIPTION_LENGTH } from '../../../src/domain/taskDescription.ts';
import { readPick } from './fieldReader.ts';
import { cleanProjectName, normalizeOdooCode, parseFloatTime, splitTaskTitle } from './odooTask.ts';
import type { DetectedTask } from './odooTask.ts';
import { taskPageKey, titleWithReference } from './taskSites.ts';
import type { FieldKey, TaskSite } from './taskSites.ts';

/** A description cut to what a task can keep. */
export function limitDescription(markdown: string): string {
  return markdown.length > MAX_TASK_DESCRIPTION_LENGTH
    ? `${markdown.slice(0, MAX_TASK_DESCRIPTION_LENGTH - 2)}
…`
    : markdown;
}

/** The picked values as a task (title, project, code, hours, description). */
export function readPickedValues(root: ParentNode, site: TaskSite) {
  const read = (field: FieldKey) => {
    const pick = site.fields[field];
    return pick ? readPick(root, pick, field) : '';
  };
  const rawTitle = read('title');
  const reference = read('code');
  const fromTitle = splitTaskTitle(rawTitle);
  const code = normalizeOdooCode(reference) ?? fromTitle.code;
  const description = read('description');
  return {
    // A code that is not an Odoo T-number stays visible at the start of the name.
    title: code || !reference ? fromTitle.title : titleWithReference(fromTitle.title, reference),
    projectName: cleanProjectName(read('project')),
    code,
    plannedMinutes: parseFloatTime(read('hours')),
    description: description ? limitDescription(description) : '',
  };
}

/** Task shown by a page of a configured app; null when the page is not one of its tasks. */
export function readSiteTask(root: ParentNode, href: string, site: TaskSite): DetectedTask | null {
  const key = taskPageKey(site.page, href);
  if (!key || new URL(href).origin !== site.origin) return null;
  const values = readPickedValues(root, site);
  // Without the name it is not (yet) a task page: lists and dialogs share the address shape.
  if (!values.title) return null;
  return {
    origin: site.origin,
    recordId: 0,
    app: { name: site.name, key },
    url: href,
    ...values,
  };
}
