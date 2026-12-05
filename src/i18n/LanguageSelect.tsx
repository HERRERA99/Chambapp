import { LANGUAGES } from './languages';
import type { Language } from './languages';
import { tx } from './tx';

/** Language picker: every language in its own name. */
export function LanguageSelect({
  value,
  onChange,
  disabled,
  className,
  id = 'idioma',
}: {
  value: Language;
  onChange: (language: Language) => void;
  disabled?: boolean;
  className?: string;
  id?: string;
}) {
  return (
    <select
      id={id}
      className={className}
      value={value}
      disabled={disabled}
      aria-label={tx('Idioma')}
      onChange={(event) => onChange(event.target.value as Language)}
    >
      {LANGUAGES.map((language) => (
        <option key={language.code} value={language.code} lang={language.code}>
          {language.name}
        </option>
      ))}
    </select>
  );
}
