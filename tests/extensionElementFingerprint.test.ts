import assert from 'node:assert/strict';
import test from 'node:test';
import {
  MIN_SCORE,
  parseFingerprint,
  scoreCandidate,
} from '../extension/src/shared/elementFingerprint.ts';
import type {
  CandidateFacts,
  ElementFingerprint,
} from '../extension/src/shared/elementFingerprint.ts';
import { parseImputeRecipe } from '../extension/src/shared/imputeRecipe.ts';

// Odoo: the dialog's «Guardar» (recorded) and the task form's «Guardar», same text.
const dialogSave: ElementFingerprint = {
  tag: 'button',
  attrs: { type: 'button', name: 'save' },
  classes: ['btn', 'btn-primary', 'o_form_button_save'],
  path: ['footer.modal-footer', 'div.modal-content', 'div.modal-dialog'],
  scope: 'Crear Partes de horas',
  inDialog: true,
  nth: 1,
  peers: 2,
};

const facts = (overrides: Partial<CandidateFacts>): CandidateFacts => ({
  tag: 'button',
  attrs: {},
  classes: [],
  path: [],
  scope: '',
  inDialog: false,
  inTopDialog: false,
  dialogOpen: true,
  text: 'guardar',
  bySelector: true,
  nth: 0,
  peers: 2,
  ...overrides,
});

const inDialog = facts({
  attrs: { type: 'button', name: 'save' },
  classes: ['btn', 'btn-primary', 'o_form_button_save'],
  path: ['footer.modal-footer', 'div.modal-content', 'div.modal-dialog'],
  scope: 'Crear Partes de horas',
  inDialog: true,
  inTopDialog: true,
  nth: 1,
});
const onForm = facts({
  attrs: { type: 'button' },
  classes: ['o_form_button_save', 'btn', 'btn-light'],
  path: ['div.o_form_buttons_edit', 'div.o_control_panel_breadcrumbs'],
  scope: 'Migrar datos',
});

test('the fingerprint tells two buttons with the same text apart', () => {
  const recorded = { text: 'Guardar', fingerprint: dialogSave };
  const right = scoreCandidate(inDialog, recorded);
  const wrong = scoreCandidate(onForm, recorded);
  assert.ok(right > wrong, `${right} > ${wrong}`);
  assert.ok(right >= MIN_SCORE);
  // Even with the dialog closed, its HTML still prefers the dialog's button.
  assert.ok(
    scoreCandidate({ ...inDialog, dialogOpen: false, inTopDialog: false }, recorded) >
      scoreCandidate({ ...onForm, dialogOpen: false }, recorded),
  );
});

test('a recipe without fingerprint prefers the element in the dialog in front', () => {
  const recorded = { text: 'Guardar' };
  assert.ok(scoreCandidate(inDialog, recorded) > scoreCandidate(onForm, recorded));
  // Text that does not match is not taken for it.
  assert.ok(scoreCandidate(facts({ bySelector: false, text: 'cancelar' }), recorded) < MIN_SCORE);
});

test('fingerprints are parsed field by field and travel inside recipes', () => {
  assert.equal(parseFingerprint(null), undefined);
  assert.equal(parseFingerprint({ tag: '<script>' }), undefined);
  const parsed = parseFingerprint({
    ...dialogSave,
    attrs: { ...dialogSave.attrs, onclick: 'evil()' },
    path: [...dialogSave.path, 1, 'a', 'b', 'c', 'd', 'e'],
    nth: -4,
  })!;
  assert.deepEqual(parsed.attrs, { type: 'button', name: 'save' });
  assert.equal(parsed.path.length, 6);
  assert.equal(parsed.nth, 0);
  const recipe = parseImputeRecipe({
    steps: [
      { kind: 'fill', target: { selector: 'textarea', text: '', label: '' }, value: 'description' },
      { kind: 'fill', target: { selector: 'input', text: '', label: '' }, value: 'hours' },
      {
        kind: 'save',
        target: { selector: 'button.save', text: 'Guardar', label: '', fingerprint: dialogSave },
      },
    ],
  });
  assert.deepEqual(recipe?.steps[2]?.target.fingerprint, dialogSave);
  assert.equal(recipe?.steps[0]?.target.fingerprint, undefined);
});
