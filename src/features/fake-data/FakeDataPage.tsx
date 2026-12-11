import { useEffect, useMemo, useState } from 'react';
import type { CSSProperties } from 'react';
import { useFeedback } from '../../shared/feedback/FeedbackContext';
import { Button, IconButton } from '../../shared/ui/Button';
import { SelectField } from '../../shared/ui/FormField';
import { Icon } from '../../shared/ui/Icon';
import type { IconName } from '../../shared/ui/Icon';
import { ToolHeader } from '../../shared/ui/ToolHeader';
import { Badge } from '../../shared/ui/Panel';
import { SegmentedControl } from '../../shared/ui/SegmentedControl';
import { FakeDataRecordCard } from './FakeDataRecordCard';
import { UserProfileCard } from './UserProfileCard';
import { PropertyDataTools } from './PropertyDataTools';
import { IdentifierValidator } from './IdentifierValidator';
import { DOCUMENT_TYPES, EUROPEAN_TAX_COUNTRIES } from './identifiers';
import type { DocumentType, TaxCountry } from './identifiers';
import { copyOnClick } from './copyOnClick';
import {
  FAKE_DATA_CATEGORIES,
  MAX_FAKE_RECORDS,
  TEST_CARD_SOURCE_URL,
  fakeDataToCsv,
  fakeDataToJson,
  fakeDataToSql,
  fakeDataToText,
  generateFakeData,
  formatFakeDataRecords,
  pickFields,
  seededRandom,
} from './fakeData.model';
import type {
  FakeDataCategoryId,
  FakeDataOptions,
  FakeDataRecord,
  FakeDataTextCase,
} from './fakeData.model';
import './fake-data.css';
import { DeveloperGenerators } from './DeveloperGenerators';
import { msg, tx } from '../../i18n/tx';

const categoryIcons: Record<FakeDataCategoryId, IconName> = {
  personal: 'user',
  banking: 'bank',
  companies: 'building',
  properties: 'home',
  cups: 'zap',
  documents: 'file',
  passport: 'file',
  socialSecurity: 'shield',
  europeanTaxIds: 'globe',
  lei: 'verified',
  isin: 'activity',
};

const categoryGroups: readonly {
  id: string;
  label: string;
  categories: readonly FakeDataCategoryId[];
}[] = [
  { id: 'users', label: msg('Usuarios'), categories: ['personal'] },
  {
    id: 'documents',
    label: msg('Documentos personales'),
    categories: ['documents', 'passport', 'socialSecurity', 'europeanTaxIds'],
  },
  {
    id: 'business',
    label: msg('Bancos y empresas'),
    categories: ['banking', 'companies', 'lei', 'isin'],
  },
  { id: 'properties', label: msg('Inmuebles'), categories: ['properties', 'cups'] },
];
const textCases: readonly { value: FakeDataTextCase; label: string }[] = [
  { value: 'original', label: msg('Original') },
  { value: 'upper', label: msg('MAYÚSCULAS') },
  { value: 'lower', label: msg('minúsculas') },
  { value: 'camel', label: msg('Camel Case') },
];
const QUANTITIES = [1, 5, 10, 25, 50, 100] as const;

type Format = 'text' | 'json' | 'csv' | 'sql';
const FORMATS: readonly { value: Format; label: string; extension: string; mime: string }[] = [
  { value: 'text', label: msg('Texto'), extension: 'txt', mime: 'text/plain' },
  { value: 'json', label: msg('JSON'), extension: 'json', mime: 'application/json' },
  { value: 'csv', label: msg('CSV'), extension: 'csv', mime: 'text/csv' },
  { value: 'sql', label: msg('SQL'), extension: 'sql', mime: 'application/sql' },
];

type GeneratedBatch = { category: FakeDataCategoryId; records: FakeDataRecord[] };

function downloadData(contents: string, format: Format, category: string) {
  const item = FORMATS.find((entry) => entry.value === format)!;
  const blob = new Blob([contents], { type: `${item.mime};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `chambapp-datos-ficticios-${category}.${item.extension}`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function serialize(records: readonly FakeDataRecord[], format: Format, table: string) {
  if (format === 'json') return fakeDataToJson(records);
  if (format === 'csv') return fakeDataToCsv(records);
  if (format === 'sql') return fakeDataToSql(records, table);
  return fakeDataToText(records);
}

/** A seed people can read and type again. */
function newSeed() {
  return Math.random().toString(36).slice(2, 8);
}

export default function FakeDataPage() {
  const [development, setDevelopment] = useState(false);
  const notify = useFeedback();
  const [count, setCount] = useState(1);
  const [countText, setCountText] = useState('1');
  const [seed, setSeed] = useState('');
  const [view, setView] = useState<'cards' | 'table'>('cards');
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const [batch, setBatch] = useState<GeneratedBatch>(() => ({
    category: 'personal',
    records: generateFakeData('personal'),
  }));
  const [generation, setGeneration] = useState(0);
  const [documentType, setDocumentType] = useState<DocumentType>('dni');
  const [taxCountry, setTaxCountry] = useState<TaxCountry>('DE');
  const [textCase, setTextCase] = useState<FakeDataTextCase>('upper');
  const [emailDomain, setEmailDomain] =
    useState<NonNullable<FakeDataOptions['emailDomain']>>('yopmail.com');
  const selected = FAKE_DATA_CATEGORIES.find((category) => category.id === batch.category)!;
  const isPropertyTool = batch.category === 'properties' || batch.category === 'cups';
  const hasEmail = batch.category === 'personal' || batch.category === 'companies';
  const showTextCase = ['personal', 'banking', 'companies'].includes(batch.category);
  const records = useMemo(
    () => formatFakeDataRecords(batch.records, showTextCase ? textCase : 'original'),
    [batch.records, textCase, showTextCase],
  );
  const fields = useMemo(() => {
    const seen = new Map<string, string>();
    for (const record of records)
      for (const field of record.fields) if (!seen.has(field.key)) seen.set(field.key, field.label);
    return [...seen].map(([key, label]) => ({ key, label }));
  }, [records]);
  const shownKeys = useMemo(
    () =>
      hidden.size ? new Set(fields.map((f) => f.key).filter((key) => !hidden.has(key))) : null,
    [fields, hidden],
  );
  const exported = useMemo(() => pickFields(records, shownKeys), [records, shownKeys]);
  const table = batch.category.replace(/[A-Z]/g, (char) => `_${char.toLowerCase()}`);

  function generate(
    category = batch.category,
    amount = count,
    changes: Pick<FakeDataOptions, 'documentType' | 'taxCountry' | 'emailDomain'> = {},
    seedText = seed,
  ) {
    setBatch({
      category,
      records: generateFakeData(category, amount, {
        documentType,
        taxCountry,
        emailDomain,
        ...(seedText.trim() ? { random: seededRandom(`${seedText.trim()}·${category}`) } : {}),
        ...changes,
      }),
    });
    setGeneration((previous) => previous + 1);
  }

  function pickCategory(category: FakeDataCategoryId) {
    setDevelopment(false);
    setHidden(new Set());
    generate(category);
  }

  function changeCount(value: number) {
    const next = Math.min(MAX_FAKE_RECORDS, Math.max(1, Math.round(value)));
    setCount(next);
    setCountText(String(next));
    generate(batch.category, next);
  }

  function regenerateRecord(index: number) {
    const replacement = generateFakeData(batch.category, 1, {
      documentType,
      taxCountry,
      emailDomain,
    })[0]!;
    setBatch({
      ...batch,
      records: batch.records.map((record, position) => (position === index ? replacement : record)),
    });
    notify(tx('Ficha {{0}} regenerada.', { 0: index + 1 }));
  }

  async function copy(value: string, message: string = tx('Datos copiados.')) {
    try {
      await navigator.clipboard.writeText(value);
      notify(message);
    } catch {
      notify(tx('No se pudo copiar. Puedes seleccionar el texto y copiarlo manualmente.'));
    }
  }

  // «G» regenerates (outside text fields), so new data is one key away.
  useEffect(() => {
    if (development) return;
    function onKey(event: KeyboardEvent) {
      if (event.key.toLowerCase() !== 'g' || event.ctrlKey || event.metaKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (target?.closest('input, textarea, select, [contenteditable="true"], dialog[open]'))
        return;
      event.preventDefault();
      document.getElementById('fake-data-generate')?.click();
    }
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [development]);

  return (
    <div className="page-stack fake-data-page">
      <ToolHeader
        icon="dice"
        title={tx('Datos ficticios')}
        description={tx(
          'Perfiles, documentos e identificadores válidos para formularios, prototipos y pruebas. Todo se genera en tu navegador.',
        )}
        actions={
          <Badge>
            <Icon name="globe" size={13} /> {tx('España y Europa')}
          </Badge>
        }
      />

      <div className="fd-layout">
        <nav className="fd-nav" aria-label={tx('Tipo de datos ficticios')}>
          {categoryGroups.map((group) => (
            <div key={group.id} className="fd-nav__group">
              <p className="eyebrow">{tx(group.label)}</p>
              {FAKE_DATA_CATEGORIES.filter((category) =>
                group.categories.includes(category.id),
              ).map((category) => (
                <button
                  key={category.id}
                  type="button"
                  className="fd-nav__item"
                  aria-pressed={!development && batch.category === category.id}
                  onClick={() => pickCategory(category.id)}
                >
                  <span className="fd-nav__icon">
                    <Icon name={categoryIcons[category.id]} size={15} />
                  </span>
                  <span className="fd-nav__text">
                    <strong>{tx(category.label)}</strong>
                    <small>{tx(category.description)}</small>
                  </span>
                </button>
              ))}
            </div>
          ))}
          <div className="fd-nav__group">
            <p className="eyebrow">{tx('Desarrollo')}</p>
            <button
              type="button"
              className="fd-nav__item"
              aria-pressed={development}
              onClick={() => setDevelopment(true)}
            >
              <span className="fd-nav__icon">
                <Icon name="code" size={15} />
              </span>
              <span className="fd-nav__text">
                <strong>{tx('UUID y texto')}</strong>
                <small>{tx('Identificadores y texto de relleno.')}</small>
              </span>
            </button>
          </div>
        </nav>

        <div className="fd-main">
          {development ? (
            <DeveloperGenerators />
          ) : (
            <>
              <section className="fd-toolbar" aria-label={tx('Generar y copiar datos')}>
                <div className="fd-toolbar__row">
                  <div className="fd-toolbar__title">
                    <span className="fd-toolbar__icon">
                      <Icon name={categoryIcons[batch.category]} size={17} />
                    </span>
                    <div>
                      <h2 id="fake-data-results-title">
                        {batch.category === 'personal' ? tx('Usuarios') : tx(selected.label)}
                      </h2>
                      <p>{tx(selected.description)}</p>
                    </div>
                  </div>
                  <Button
                    id="fake-data-generate"
                    variant="primary"
                    icon="refresh"
                    title={tx('Atajo: tecla G')}
                    onClick={() => generate()}
                  >
                    {isPropertyTool ? tx('Generar ambos tipos') : tx('Generar')}
                    <kbd className="fd-kbd">{tx('G')}</kbd>
                  </Button>
                </div>

                <div className="fd-toolbar__row fd-toolbar__options">
                  <div className="fd-quantity">
                    <span className="fd-label">
                      {isPropertyTool ? tx('Por tipo') : tx('Cantidad')}
                    </span>
                    <div className="fd-quantity__controls">
                      <IconButton
                        icon="minus"
                        label={tx('Una menos')}
                        disabled={count <= 1}
                        onClick={() => changeCount(count - 1)}
                      />
                      <input
                        inputMode="numeric"
                        aria-label={tx('Cantidad de fichas')}
                        value={countText}
                        onChange={(event) => setCountText(event.target.value.replace(/\D/g, ''))}
                        onBlur={() => changeCount(Number(countText) || 1)}
                        onKeyDown={(event) => {
                          if (event.key === 'Enter') changeCount(Number(countText) || 1);
                        }}
                      />
                      <IconButton
                        icon="plus"
                        label={tx('Una más')}
                        disabled={count >= MAX_FAKE_RECORDS}
                        onClick={() => changeCount(count + 1)}
                      />
                    </div>
                    <div className="fd-chips" role="group" aria-label={tx('Cantidades rápidas')}>
                      {QUANTITIES.map((amount) => (
                        <button
                          key={amount}
                          type="button"
                          aria-pressed={count === amount}
                          onClick={() => changeCount(amount)}
                        >
                          {amount}
                        </button>
                      ))}
                    </div>
                  </div>

                  {hasEmail ? (
                    <SelectField
                      label={tx('Correo')}
                      value={emailDomain}
                      onChange={(event) => {
                        const value = event.target.value as NonNullable<
                          FakeDataOptions['emailDomain']
                        >;
                        setEmailDomain(value);
                        generate(batch.category, count, { emailDomain: value });
                      }}
                    >
                      <option value="yopmail.com">{tx('yopmail.com')}</option>
                      <option value="example.com">{tx('example.com')}</option>
                    </SelectField>
                  ) : null}
                  {batch.category === 'documents' ? (
                    <SelectField
                      label={tx('Documento')}
                      value={documentType}
                      onChange={(event) => {
                        const value = event.target.value as DocumentType;
                        setDocumentType(value);
                        generate(batch.category, count, { documentType: value });
                      }}
                    >
                      {DOCUMENT_TYPES.map((item) => (
                        <option key={item.value} value={item.value}>
                          {tx(item.label)}
                        </option>
                      ))}
                    </SelectField>
                  ) : null}
                  {batch.category === 'europeanTaxIds' || batch.category === 'isin' ? (
                    <SelectField
                      label={tx('País')}
                      value={taxCountry}
                      title={
                        batch.category === 'isin'
                          ? tx('Prefijo de país del identificador de prueba.')
                          : tx(
                              EUROPEAN_TAX_COUNTRIES.find((country) => country.value === taxCountry)
                                ?.description ?? '',
                            )
                      }
                      onChange={(event) => {
                        const value = event.target.value as TaxCountry;
                        setTaxCountry(value);
                        generate(batch.category, count, { taxCountry: value });
                      }}
                    >
                      {EUROPEAN_TAX_COUNTRIES.map((item) => (
                        <option key={item.value} value={item.value}>
                          {tx(item.label)}
                        </option>
                      ))}
                    </SelectField>
                  ) : null}
                  {showTextCase ? (
                    <div
                      className="fd-field"
                      title={tx(
                        'Se aplica a nombres y direcciones; los códigos conservan su formato.',
                      )}
                    >
                      <span className="fd-label">{tx('Texto')}</span>
                      <SegmentedControl
                        label={tx('Formato del texto generado')}
                        options={textCases.map((item) => ({ ...item, label: tx(item.label) }))}
                        value={textCase}
                        onChange={setTextCase}
                      />
                    </div>
                  ) : null}
                  {isPropertyTool ? null : (
                    <div className="fd-field fd-seed">
                      <label className="fd-label" htmlFor="fake-data-seed">
                        {tx('Semilla')}
                      </label>
                      <div className="fd-seed__controls">
                        <input
                          id="fake-data-seed"
                          value={seed}
                          placeholder={tx('Aleatoria')}
                          spellCheck={false}
                          title={tx('Con la misma semilla se generan siempre los mismos datos.')}
                          onChange={(event) => setSeed(event.target.value.slice(0, 40))}
                          onKeyDown={(event) => {
                            if (event.key === 'Enter') generate();
                          }}
                        />
                        <IconButton
                          icon="dice"
                          label={tx('Nueva semilla')}
                          onClick={() => {
                            const value = newSeed();
                            setSeed(value);
                            generate(batch.category, count, {}, value);
                          }}
                        />
                        {seed ? (
                          <IconButton
                            icon="close"
                            label={tx('Quitar la semilla')}
                            onClick={() => setSeed('')}
                          />
                        ) : null}
                      </div>
                    </div>
                  )}
                </div>

                {isPropertyTool ? null : (
                  <div className="fd-toolbar__row fd-toolbar__export">
                    <div className="fd-views" role="group" aria-label={tx('Vista de los datos')}>
                      <button
                        type="button"
                        aria-pressed={view === 'cards'}
                        onClick={() => setView('cards')}
                      >
                        <Icon name="grid" size={14} /> {tx('Fichas')}
                      </button>
                      <button
                        type="button"
                        aria-pressed={view === 'table'}
                        onClick={() => setView('table')}
                      >
                        <Icon name="tasks" size={14} /> {tx('Tabla')}
                      </button>
                    </div>
                    <details className="fd-fields">
                      <summary>
                        <Icon name="settings" size={14} />
                        {tx('Campos {{0}}/{{1}}', {
                          0: fields.length - hidden.size,
                          1: fields.length,
                        })}
                        <Icon name="chevron" size={13} />
                      </summary>
                      <div className="fd-fields__menu">
                        <div className="fd-fields__tools">
                          <button type="button" onClick={() => setHidden(new Set())}>
                            {tx('Todos')}
                          </button>
                          <button
                            type="button"
                            onClick={() => setHidden(new Set(fields.map((field) => field.key)))}
                          >
                            {tx('Ninguno')}
                          </button>
                        </div>
                        {fields.map((field) => (
                          <label key={field.key} className="checkbox-label">
                            <input
                              type="checkbox"
                              checked={!hidden.has(field.key)}
                              onChange={(event) =>
                                setHidden((old) => {
                                  const next = new Set(old);
                                  if (event.target.checked) next.delete(field.key);
                                  else next.add(field.key);
                                  return next;
                                })
                              }
                            />
                            {tx(field.label)}
                          </label>
                        ))}
                      </div>
                    </details>
                    <span className="fd-toolbar__spacer" />
                    <div className="fd-export" role="group" aria-label={tx('Copiar los datos')}>
                      <span className="fd-label">
                        <Icon name="copy" size={13} /> {tx('Copiar')}
                      </span>
                      {FORMATS.map((format) => (
                        <button
                          key={format.value}
                          type="button"
                          disabled={!exported.length}
                          onClick={() =>
                            void copy(
                              serialize(exported, format.value, table),
                              tx('Copiado en {{0}}.', { 0: tx(format.label) }),
                            )
                          }
                        >
                          {tx(format.label)}
                        </button>
                      ))}
                    </div>
                    <div className="fd-export" role="group" aria-label={tx('Descargar los datos')}>
                      <span className="fd-label">
                        <Icon name="download" size={13} /> {tx('Descargar')}
                      </span>
                      {FORMATS.filter((format) => format.value !== 'text').map((format) => (
                        <button
                          key={format.value}
                          type="button"
                          aria-label={tx('Descargar en {{0}}', { 0: tx(format.label) })}
                          disabled={!exported.length}
                          onClick={() =>
                            downloadData(
                              serialize(exported, format.value, table),
                              format.value,
                              batch.category,
                            )
                          }
                        >
                          {tx(format.label)}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </section>

              {batch.category === 'lei' || batch.category === 'isin' ? (
                <IdentifierValidator
                  key={batch.category}
                  kind={batch.category}
                  sample={
                    records[0]?.fields.find((field) => field.key === batch.category)?.value ?? ''
                  }
                />
              ) : null}

              {isPropertyTool ? (
                <PropertyDataTools
                  key={`${batch.category}-${count}-${generation}`}
                  category={batch.category === 'properties' ? 'properties' : 'cups'}
                  count={count}
                  onCopy={copy}
                  onDownload={(items, extension) =>
                    downloadData(
                      extension === 'json' ? fakeDataToJson(items) : fakeDataToCsv(items),
                      extension,
                      batch.category,
                    )
                  }
                />
              ) : view === 'table' ? (
                <FakeDataTable
                  records={exported}
                  fields={fields.filter((field) => !hidden.has(field.key))}
                  onCopy={copy}
                  onRegenerate={regenerateRecord}
                />
              ) : (
                <section className="fake-data-results" aria-labelledby="fake-data-results-title">
                  <div className="fake-data-records">
                    {records.map((record, index) =>
                      batch.category === 'personal' ? (
                        <UserProfileCard
                          key={`${batch.category}-${index}`}
                          record={record}
                          index={index}
                          onCopy={copy}
                          onRegenerate={() => regenerateRecord(index)}
                        />
                      ) : (
                        <FakeDataRecordCard
                          key={`${batch.category}-${index}`}
                          record={record}
                          index={index}
                          icon={categoryIcons[batch.category]}
                          onCopy={copy}
                          onRegenerate={() => regenerateRecord(index)}
                        />
                      ),
                    )}
                  </div>
                </section>
              )}

              <div className="fake-data-note">
                <Icon name="info" size={16} />
                <p>
                  {tx('Datos sintéticos para pruebas.')}
                  {batch.category === 'personal' || batch.category === 'companies'
                    ? tx(' Los correos usan {{0}} y los teléfonos son de ejemplo.', {
                        0: emailDomain,
                      })
                    : null}
                  {batch.category === 'banking' || batch.category === 'personal' ? (
                    <>
                      {' '}
                      {tx('Los IBAN corresponden a una entidad ficticia y las tarjetas usan')}{' '}
                      <a href={TEST_CARD_SOURCE_URL} target="_blank" rel="noreferrer">
                        {tx('números de prueba')}
                      </a>
                      .
                    </>
                  ) : null}
                  {seed ? ` ${tx('Semilla «{{0}}»: los datos se repiten.', { 0: seed })}` : null}
                </p>
              </div>
              <p className="sr-only" role="status" aria-live="polite" aria-atomic="true">
                {generation > 0
                  ? isPropertyTool
                    ? tx('Lote {{0}} listo: {{1}} códigos, {{2}} por tipo, de {{3}}.', {
                        0: generation,
                        1: count * 2,
                        2: count,
                        3: tx(selected.label).toLowerCase(),
                      })
                    : tx('Lote {{0}} listo: {{1}} fichas de {{2}}.', {
                        0: generation,
                        1: count,
                        2: tx(selected.label).toLowerCase(),
                      })
                  : ''}
              </p>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

/** Every record as a row; click a cell to copy it. Uses the whole width. */
function FakeDataTable({
  records,
  fields,
  onCopy,
  onRegenerate,
}: {
  records: FakeDataRecord[];
  fields: { key: string; label: string }[];
  onCopy: (value: string, message?: string) => Promise<void>;
  onRegenerate: (index: number) => void;
}) {
  if (!fields.length)
    return (
      <div className="fd-empty">
        <Icon name="settings" size={24} />
        <p>{tx('Elige al menos un campo en «Campos».')}</p>
      </div>
    );
  return (
    <div className="fd-table-scroll" aria-labelledby="fake-data-results-title" role="region">
      <table className="fd-table">
        <thead>
          <tr>
            <th scope="col">#</th>
            {fields.map((field) => (
              <th key={field.key} scope="col">
                {tx(field.label)}
              </th>
            ))}
            <th scope="col">
              <span className="sr-only">{tx('Acciones')}</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {records.map((record, index) => {
            const values = new Map(record.fields.map((field) => [field.key, field.value]));
            return (
              <tr key={`${record.id}-${index}`} style={{ '--i': index } as CSSProperties}>
                <th scope="row" className="mono">
                  {index + 1}
                </th>
                {fields.map((field) => {
                  const value = values.get(field.key) ?? '';
                  return (
                    <td key={field.key}>
                      <span
                        {...copyOnClick(
                          () => void onCopy(value, tx('{{0}}: copiado.', { 0: tx(field.label) })),
                        )}
                      >
                        {value}
                      </span>
                    </td>
                  );
                })}
                <td className="fd-table__actions">
                  <IconButton
                    icon="copy"
                    label={tx('Copiar la fila {{0}}', { 0: index + 1 })}
                    onClick={() =>
                      void onCopy(
                        fields.map((field) => values.get(field.key) ?? '').join('\t'),
                        tx('Fila {{0}} copiada.', { 0: index + 1 }),
                      )
                    }
                  />
                  <IconButton
                    icon="refresh"
                    label={tx('Regenerar la fila {{0}}', { 0: index + 1 })}
                    onClick={() => onRegenerate(index)}
                  />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
