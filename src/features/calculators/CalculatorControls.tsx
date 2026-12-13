import { useId } from 'react';
import type { KeyboardEvent } from 'react';
import { Icon } from '../../shared/ui/Icon';
import { tx } from '../../i18n/tx';
import { formatClockDuration, parseDurationText } from './calculators.model';
import { COPY_FORMATS, formatDecimal, formatHuman } from './copyFormat';
import type { CopyFormat } from './copyFormat';

/** Switch of the copy format, for the header of a calculator. */
export function CopyFormatSwitch({
  value,
  onChange,
}: {
  value: CopyFormat;
  onChange: (value: CopyFormat) => void;
}) {
  return (
    <div className="calc-copy-format" role="group" aria-label={tx('Formato al copiar')}>
      <span className="calc-copy-format__label">
        <Icon name="copy" size={13} /> {tx('Copiar como')}
      </span>
      {COPY_FORMATS.map((item) => (
        <button
          key={item.value}
          type="button"
          aria-pressed={value === item.value}
          onClick={() => onChange(item.value)}
        >
          {tx(item.label)}
        </button>
      ))}
    </div>
  );
}

/**
 * A duration typed as people write it (see parseDurationText). ↑/↓ add or take 15 min
 * (Shift: 1 h); leaving the field writes it as «h:mm». Below it, how it was understood.
 */
export function DurationInput({
  label,
  value,
  onChange,
  onEnter,
  hideLabel = false,
  hint = true,
  size = 'normal',
  placeholder = '0:00',
  autoFocus = false,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  onEnter?: () => void;
  hideLabel?: boolean;
  hint?: boolean;
  size?: 'normal' | 'large' | 'compact';
  placeholder?: string;
  autoFocus?: boolean;
}) {
  const id = useId();
  const minutes = parseDurationText(value);
  const invalid = value.trim() !== '' && minutes === null;

  function step(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'Enter' && onEnter) {
      event.preventDefault();
      onEnter();
      return;
    }
    if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
    event.preventDefault();
    const delta = (event.shiftKey ? 60 : 15) * (event.key === 'ArrowUp' ? 1 : -1);
    onChange(formatClockDuration(Math.max(0, Math.min(9999 * 60 + 59, (minutes ?? 0) + delta))));
  }

  return (
    <div className={`calc-duration calc-duration--${size}`}>
      <label htmlFor={id} className={hideLabel ? 'sr-only' : 'calc-duration__label'}>
        {label}
      </label>
      <input
        id={id}
        type="text"
        inputMode="decimal"
        autoComplete="off"
        spellCheck={false}
        value={value}
        placeholder={placeholder}
        aria-invalid={invalid}
        aria-describedby={hint ? `${id}-hint` : undefined}
        autoFocus={autoFocus}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={step}
        onBlur={() => {
          if (minutes !== null && value.trim() !== formatClockDuration(minutes))
            onChange(formatClockDuration(minutes));
        }}
      />
      {hint ? (
        <span id={`${id}-hint`} className="calc-duration__hint" data-invalid={invalid}>
          {invalid
            ? tx('Escribe 7:30, 7h30, 7,5 o 450m')
            : minutes === null
              ? tx('↑ ↓ suman o restan 15 min')
              : tx('{{0}} · {{1}} h', { 0: formatHuman(minutes), 1: formatDecimal(minutes) })}
        </span>
      ) : null}
    </div>
  );
}

/** A big «6 h 24 min» with the decimal hours below. */
export function DurationValue({
  minutes,
  size = 'large',
  decimal = true,
}: {
  minutes: number | null;
  size?: 'large' | 'medium' | 'small';
  decimal?: boolean;
}) {
  if (minutes === null)
    return (
      <span className={`calc-value calc-value--${size}`}>
        <span className="sr-only">{tx('Sin resultado')}</span>
        <span aria-hidden="true">—</span>
      </span>
    );
  const value = Math.abs(minutes);
  return (
    <span className={`calc-value calc-value--${size}`} data-negative={minutes < 0}>
      <span className="sr-only">{formatHuman(minutes)}</span>
      <span aria-hidden="true" className="calc-value__main">
        {minutes < 0 ? <span className="calc-value__sign">−</span> : null}
        {Math.floor(value / 60)}
        <small>{tx('h')}</small>
        {String(value % 60).padStart(2, '0')}
        <small>{tx('min')}</small>
      </span>
      {decimal ? (
        <span className="calc-value__decimal mono">
          {tx('{{0}}{{1}} h', { 0: minutes < 0 ? '−' : '', 1: formatDecimal(value) })}
        </span>
      ) : null}
    </span>
  );
}

/** Quick choices of a duration («7:30», «8:00»…). */
export function DurationPresets({
  presets,
  value,
  onPick,
  label,
}: {
  presets: readonly number[];
  value: number | null;
  onPick: (minutes: number) => void;
  label: string;
}) {
  return (
    <div className="calc-presets" role="group" aria-label={label}>
      {presets.map((preset) => (
        <button
          key={preset}
          type="button"
          aria-pressed={value === preset}
          onClick={() => onPick(preset)}
        >
          {formatClockDuration(preset)}
        </button>
      ))}
    </div>
  );
}
