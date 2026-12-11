import { useEffect, useId, useRef } from 'react';
import type { RefObject } from 'react';
import { basicSetup } from 'codemirror';
import { Compartment, EditorState } from '@codemirror/state';
import { EditorView, placeholder as placeholderText } from '@codemirror/view';
import { json } from '@codemirror/lang-json';
import { linter, lintGutter } from '@codemirror/lint';
import type { Diagnostic } from '@codemirror/lint';
import { HighlightStyle, syntaxHighlighting } from '@codemirror/language';
import { tags } from '@lezer/highlight';
import { tx } from '../../i18n/tx';
import { scanJson } from './jsonScan';

/** Chambapp's dark look for CodeMirror, built only from the design tokens. */
const theme = EditorView.theme(
  {
    '&': {
      height: '100%',
      color: 'var(--text)',
      backgroundColor: 'var(--surface-low)',
      fontSize: 'var(--code-size, 12.5px)',
    },
    '&.cm-focused': { outline: 'none' },
    '.cm-scroller': { fontFamily: 'var(--font-mono)', lineHeight: '1.65' },
    '.cm-content': { caretColor: 'var(--accent)', padding: '10px 0' },
    '.cm-cursor, .cm-dropCursor': { borderLeftColor: 'var(--accent)', borderLeftWidth: '2px' },
    '.cm-gutters': {
      backgroundColor: 'var(--surface-low)',
      color: 'var(--dim)',
      border: 'none',
      borderRight: '1px solid var(--border-subtle)',
    },
    '.cm-lineNumbers .cm-gutterElement': { padding: '0 10px 0 14px' },
    '.cm-activeLineGutter': { backgroundColor: 'transparent', color: 'var(--accent-soft)' },
    '.cm-activeLine': {
      backgroundColor: 'color-mix(in srgb, var(--surface-raised) 45%, transparent)',
    },
    '&.cm-focused .cm-selectionBackground, .cm-selectionBackground, ::selection': {
      backgroundColor: 'color-mix(in srgb, var(--accent) 28%, transparent) !important',
    },
    '.cm-selectionMatch': {
      backgroundColor: 'color-mix(in srgb, var(--accent-soft) 14%, transparent)',
    },
    '.cm-matchingBracket': {
      backgroundColor: 'color-mix(in srgb, var(--accent) 18%, transparent)',
      outline: '1px solid color-mix(in srgb, var(--accent) 45%, transparent)',
    },
    '.cm-foldPlaceholder': {
      backgroundColor: 'var(--surface-raised)',
      border: '1px solid var(--border)',
      color: 'var(--muted)',
      padding: '0 6px',
    },
    '.cm-foldGutter .cm-gutterElement': { color: 'var(--dim)', cursor: 'pointer' },
    '.cm-tooltip': {
      backgroundColor: 'var(--surface-raised)',
      border: '1px solid var(--border)',
      color: 'var(--text)',
      borderRadius: '6px',
    },
    '.cm-tooltip-lint': { padding: '2px' },
    '.cm-diagnostic': { fontFamily: 'var(--font-body)', fontSize: '12px' },
    '.cm-diagnostic-error': { borderLeftColor: 'var(--danger)' },
    '.cm-lintRange-error': {
      backgroundImage: 'none',
      textDecoration: 'underline wavy var(--danger)',
      textUnderlineOffset: '3px',
    },
    '.cm-lint-marker-error': { content: 'none' },
    '.cm-placeholder': { color: 'var(--dim)' },
    '.cm-searchMatch': {
      backgroundColor: 'color-mix(in srgb, var(--warning) 30%, transparent)',
      outline: '1px solid color-mix(in srgb, var(--warning) 50%, transparent)',
    },
    '.cm-searchMatch.cm-searchMatch-selected': {
      backgroundColor: 'color-mix(in srgb, var(--warning) 55%, transparent)',
    },
    // Search and replace panel, styled like the app's toolbars.
    '.cm-panels': {
      backgroundColor: 'var(--surface)',
      color: 'var(--text)',
    },
    '.cm-panels.cm-panels-top': { borderBottom: '1px solid var(--border)' },
    '.cm-panels.cm-panels-bottom': { borderTop: '1px solid var(--border)' },
    '.cm-panel.cm-search': {
      display: 'flex',
      flexWrap: 'wrap',
      alignItems: 'center',
      gap: '6px',
      padding: '8px 36px 8px 10px',
      fontFamily: 'var(--font-body)',
      fontSize: '12px',
    },
    '.cm-panel.cm-search br': { flexBasis: '100%', height: 0, content: '""' },
    '.cm-panel.cm-search input[type=checkbox]': { accentColor: 'var(--accent)' },
    '.cm-panel.cm-search label': { display: 'inline-flex', alignItems: 'center', gap: '4px' },
    '.cm-textfield': {
      minHeight: '30px',
      padding: '4px 8px',
      border: '1px solid var(--border)',
      borderRadius: '4px',
      backgroundColor: 'var(--surface-low)',
      color: 'var(--text)',
      fontFamily: 'var(--font-mono)',
      fontSize: '12px',
    },
    '.cm-textfield:focus': { outline: 'none', borderColor: 'var(--accent)' },
    '.cm-button': {
      minHeight: '30px',
      padding: '4px 10px',
      border: '1px solid var(--border)',
      borderRadius: '4px',
      backgroundImage: 'none',
      backgroundColor: 'var(--surface-raised)',
      color: 'var(--text)',
      fontSize: '12px',
      textTransform: 'none',
      cursor: 'pointer',
    },
    '.cm-button:hover': { borderColor: 'var(--muted)' },
    '.cm-panel.cm-search [name=close]': {
      top: '8px',
      right: '8px',
      width: '26px',
      height: '26px',
      color: 'var(--muted)',
      fontSize: '18px',
      cursor: 'pointer',
    },
  },
  { dark: true },
);

const highlight = HighlightStyle.define([
  { tag: tags.propertyName, color: 'var(--json-key, var(--accent-soft))' },
  { tag: tags.string, color: 'var(--json-string, var(--success))' },
  { tag: tags.number, color: 'var(--json-number, var(--warning))' },
  { tag: [tags.bool, tags.null], color: 'var(--json-literal, #9cb8ff)' },
  { tag: [tags.brace, tags.squareBracket, tags.separator], color: 'var(--muted)' },
]);

/** Errors with line, column and a translated reason, from the same scanner as the page. */
const jsonLinter = linter(
  (view): Diagnostic[] => {
    const text = view.state.doc.toString();
    if (!text.trim()) return [];
    const result = scanJson(text);
    if (result.ok) return [];
    const from = result.error.offset;
    return [
      {
        from,
        to: Math.min(text.length, from + 1),
        severity: 'error',
        message: tx(result.error.message),
      },
    ];
  },
  { delay: 250 },
);

export type CursorInfo = { offset: number; line: number; column: number; selected: number };

/**
 * JSON editor (or read-only viewer) with line numbers, folding, search (Ctrl+F),
 * bracket matching and inline errors. `viewRef` gives the page the CodeMirror view for
 * commands (jump to a value, fold everything, open search…).
 */
export function CodeEditor({
  label,
  value,
  onChange,
  onCursor,
  viewRef,
  readOnly = false,
  wrap = false,
  placeholder = tx('Pega aquí tu JSON…'),
}: {
  label: string;
  value: string;
  onChange?: (value: string) => void;
  onCursor?: (cursor: CursorInfo) => void;
  viewRef?: RefObject<EditorView | null>;
  readOnly?: boolean;
  wrap?: boolean;
  placeholder?: string;
}) {
  const id = useId();
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const wrapping = useRef(new Compartment());
  const change = useRef(onChange);
  const cursor = useRef(onCursor);
  useEffect(() => {
    change.current = onChange;
    cursor.current = onCursor;
  }, [onChange, onCursor]);

  useEffect(() => {
    if (!host.current) return;
    const editor = new EditorView({
      parent: host.current,
      state: EditorState.create({
        doc: value,
        extensions: [
          basicSetup,
          json(),
          theme,
          syntaxHighlighting(highlight),
          placeholderText(placeholder),
          wrapping.current.of(wrap ? EditorView.lineWrapping : []),
          EditorView.contentAttributes.of({ 'aria-labelledby': id }),
          EditorState.readOnly.of(readOnly),
          EditorView.editable.of(!readOnly),
          ...(readOnly ? [] : [jsonLinter, lintGutter()]),
          EditorView.updateListener.of((update) => {
            if (update.docChanged) change.current?.(update.state.doc.toString());
            if (update.docChanged || update.selectionSet) {
              const range = update.state.selection.main;
              const line = update.state.doc.lineAt(range.head);
              cursor.current?.({
                offset: range.head,
                line: line.number,
                column: range.head - line.from + 1,
                selected: range.to - range.from,
              });
            }
          }),
        ],
      }),
    });
    view.current = editor;
    if (viewRef) viewRef.current = editor;
    return () => {
      editor.destroy();
      view.current = null;
      if (viewRef) viewRef.current = null;
    };
    // The editor is created once; `value` and `wrap` changes are applied below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [readOnly, placeholder, id]);

  useEffect(() => {
    view.current?.dispatch({
      effects: wrapping.current.reconfigure(wrap ? EditorView.lineWrapping : []),
    });
  }, [wrap]);

  // Outside changes (example, format, opened file) replace the document; Ctrl+Z undoes them.
  useEffect(() => {
    const editor = view.current;
    if (!editor) return;
    const current = editor.state.doc.toString();
    if (current !== value)
      editor.dispatch({ changes: { from: 0, to: current.length, insert: value } });
  }, [value]);

  return (
    <div className="dev-editor">
      <span id={id} className="sr-only">
        {label}
      </span>
      <div className="dev-code" ref={host} />
    </div>
  );
}
