import { useState } from 'react';
import { Button } from '../../shared/ui/Button';
import { InputField } from '../../shared/ui/FormField';
import { Icon } from '../../shared/ui/Icon';
import { validateIsin, validateLei } from './identifiers';
import { validateCadastralReference, validateCups } from './propertyIdentifiers';
import { msg, tx } from '../../i18n/tx';

type IdentifierKind = 'lei' | 'isin' | 'cadastral' | 'cups';
const configurations = {
  lei: {
    title: msg('Validar un código LEI'),
    label: msg('Código LEI'),
    placeholder: msg('Introduce un LEI de 20 caracteres'),
    validate: validateLei,
  },
  isin: {
    title: msg('Validar un código ISIN'),
    label: msg('Código ISIN'),
    placeholder: msg('Introduce un ISIN de 12 caracteres'),
    validate: validateIsin,
  },
  cadastral: {
    title: msg('Verificar referencia catastral'),
    label: msg('Referencia catastral'),
    placeholder: msg('Introduce una referencia de 20 caracteres'),
    validate: validateCadastralReference,
  },
  cups: {
    title: msg('Verificar código CUPS'),
    label: msg('Código CUPS'),
    placeholder: msg('Introduce un CUPS de 20 o 22 caracteres'),
    validate: validateCups,
  },
} as const;

export function IdentifierValidator({
  kind,
  sample,
  inline = false,
}: {
  kind: IdentifierKind;
  sample: string;
  inline?: boolean;
}) {
  const [value, setValue] = useState('');
  const [result, setResult] = useState<boolean | null>(null);
  const config = configurations[kind];
  const validate = config.validate;

  const body = (
    <div className="fake-data-validator__body">
      <p className="muted">{tx('Comprueba el formato y los caracteres de control.')}</p>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          setResult(validate(value));
        }}
      >
        <InputField
          label={tx(config.label)}
          placeholder={tx(config.placeholder)}
          value={value}
          required
          maxLength={64}
          spellCheck={false}
          autoComplete="off"
          onChange={(event) => {
            setValue(event.target.value);
            setResult(null);
          }}
        />
        <Button type="submit" icon="verified">
          {inline ? tx('Verificar') : tx('Validar código')}
        </Button>
      </form>
      <Button
        variant="ghost"
        icon="copy"
        onClick={() => {
          setValue(sample);
          setResult(validate(sample));
        }}
      >
        {tx('Usar el código generado')}
      </Button>
      <div role="status" aria-live="polite" aria-atomic="true">
        {result === null ? null : (
          <p
            className={`fake-data-validator__result ${result ? 'fake-data-validator__result--valid' : ''}`}
          >
            <Icon name={result ? 'verified' : 'close'} size={17} />
            {result
              ? tx('Formato y dígitos de control correctos.')
              : tx('El formato o los dígitos de control no son correctos.')}
          </p>
        )}
      </div>
      <p className="field__hint">
        {tx(
          'La comprobación es estructural y no acredita que el código esté asignado o registrado.',
        )}
      </p>
    </div>
  );
  return inline ? (
    <section
      className="panel fake-data-validator fake-data-validator--inline"
      aria-label={tx(config.title)}
    >
      <h3>
        <Icon name="shield" size={18} />
        {tx(config.title)}
      </h3>
      {body}
    </section>
  ) : (
    <details className="panel fake-data-validator">
      <summary>
        <Icon name="shield" size={19} />
        <span>{tx(config.title)}</span>
        <Icon name="chevron" size={17} />
      </summary>
      {body}
    </details>
  );
}
