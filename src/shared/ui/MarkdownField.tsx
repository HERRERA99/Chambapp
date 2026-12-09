import { useId, useLayoutEffect, useRef, useState } from 'react';
import { MarkdownPreview } from './MarkdownPreview';
import { SegmentedControl } from './SegmentedControl';
import { tx } from '../../i18n/tx';

type Mode = 'edit' | 'preview';

/**
 * Markdown text with a write / preview switch. The textarea grows with its content up
 * to a share of the screen and scrolls after that, so long texts fit in a dialog.
 */
export function MarkdownField({
  label,
  value,
  onChange,
  maxLength,
  disabled = false,
  placeholder,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  maxLength: number;
  disabled?: boolean;
  placeholder?: string;
}) {
  const id = useId();
  const [mode, setMode] = useState<Mode>('edit');
  const area = useRef<HTMLTextAreaElement>(null);

  useLayoutEffect(() => {
    const element = area.current;
    if (!element) return;
    const fit = () => {
      element.style.height = 'auto';
      element.style.height = `${element.scrollHeight + 2}px`;
    };
    fit();
    // A dialog that opens in this same render has no layout yet: measure again once shown.
    const frame = requestAnimationFrame(fit);
    return () => cancelAnimationFrame(frame);
  }, [value, mode]);

  return (
    <div className="field markdown-field">
      <div className="markdown-field__toolbar">
        <label htmlFor={id}>{label}</label>
        <SegmentedControl
          label={tx('Vista de la descripción')}
          value={mode}
          onChange={setMode}
          options={[
            { value: 'edit', label: tx('Escribir') },
            { value: 'preview', label: tx('Vista previa') },
          ]}
        />
      </div>
      {mode === 'edit' ? (
        <textarea
          ref={area}
          id={id}
          value={value}
          maxLength={maxLength}
          disabled={disabled}
          placeholder={placeholder}
          aria-describedby={`${id}-hint`}
          onChange={(event) => onChange(event.target.value)}
        />
      ) : (
        <div className="markdown-field__preview" id={id} tabIndex={0}>
          <MarkdownPreview content={value} />
        </div>
      )}
      <span id={`${id}-hint`} className="field__hint markdown-field__hint">
        <span>{tx('Markdown: # títulos · **negrita** · - listas · [texto](enlace)')}</span>
        <span>
          {value.length.toLocaleString('es')} / {maxLength.toLocaleString('es')}
        </span>
      </span>
    </div>
  );
}
