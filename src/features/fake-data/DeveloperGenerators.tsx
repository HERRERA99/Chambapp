import { copyOnClick } from './copyOnClick';
import { useState } from 'react';
import { Button } from '../../shared/ui/Button';
import { InputField } from '../../shared/ui/FormField';
import { Icon } from '../../shared/ui/Icon';
import { Badge } from '../../shared/ui/Panel';
import { useFeedback } from '../../shared/feedback/FeedbackContext';
import { generatePlainText } from './plainText';
import './developer-generators.css';
import { msg, tx } from '../../i18n/tx';
import { currentLocale } from '../../i18n';

const tools = [
  {
    id: 'uuid',
    title: msg('UUID v4'),
    description: msg('Identificadores únicos para tus pruebas y proyectos.'),
    icon: 'dice',
  },
  {
    id: 'text',
    title: msg('Texto plano'),
    description: msg('Contenido de ejemplo con una longitud exacta.'),
    icon: 'file',
  },
] as const;

export function DeveloperGenerators() {
  const notify = useFeedback();
  const [tool, setTool] = useState<'uuid' | 'text'>('uuid');
  const [count, setCount] = useState('1');
  const [length, setLength] = useState('500');
  const [uuids, setUuids] = useState<string[]>([]);
  const [text, setText] = useState('');
  const isUuid = tool === 'uuid';
  const amount = Number(isUuid ? count : length);
  const valid = Number.isInteger(amount) && amount >= 1 && amount <= (isUuid ? 100 : 100000);
  const output = isUuid ? uuids.join('\n') : text;
  const selected = tools.find((item) => item.id === tool)!;
  async function copy(value: string) {
    try {
      await navigator.clipboard.writeText(value);
      notify(tx('Copiado.'));
    } catch {
      notify(tx('No se pudo copiar. Puedes seleccionar el texto.'));
    }
  }
  function generate() {
    if (!valid) return;
    if (isUuid) setUuids(Array.from({ length: amount }, () => crypto.randomUUID()));
    else setText(generatePlainText(amount));
  }
  return (
    <div className="fake-generator-stack">
      <div
        className="fake-data-categories fake-data-categories--compact"
        role="group"
        aria-label={tx('Generadores de desarrollo')}
      >
        {tools.map((item) => (
          <button
            key={item.id}
            type="button"
            className="fake-data-category"
            aria-pressed={tool === item.id}
            title={tx(item.description)}
            onClick={() => setTool(item.id)}
          >
            <span className="fake-data-category__icon">
              <Icon name={item.icon} size={18} />
            </span>
            <strong>{tx(item.title)}</strong>
          </button>
        ))}
      </div>
      <section
        className="panel fake-data-controls"
        aria-label={tx('Opciones de generación de desarrollo')}
      >
        <div className="fake-data-controls__intro">
          <span className="fake-data-controls__icon">
            <Icon name={selected.icon} size={23} />
          </span>
          <div>
            <p className="eyebrow">{tx('Generadores para desarrollo')}</p>
            <h2>
              {isUuid ? tx('Identificadores listos para usar') : tx('El texto que necesitas')}
            </h2>
            <p>
              {isUuid
                ? tx('Genera de 1 a 100 UUID v4, uno por línea.')
                : tx('De 1 a 100.000 caracteres, incluidos espacios y signos.')}
            </p>
          </div>
        </div>
        <div className="fake-data-controls__actions">
          <InputField
            label={isUuid ? tx('Cantidad de UUID') : tx('Longitud del texto')}
            type="number"
            min={1}
            max={isUuid ? 100 : 100000}
            value={isUuid ? count : length}
            onChange={(event) =>
              isUuid ? setCount(event.target.value) : setLength(event.target.value)
            }
          />
          <Button variant="primary" icon="refresh" disabled={!valid} onClick={generate}>
            {isUuid ? tx('Generar UUID') : tx('Generar texto')}
          </Button>
        </div>
        {!valid ? (
          <p className="field__hint" role="alert">
            {isUuid
              ? tx('Introduce de 1 a 100 UUID.')
              : tx('Introduce entre 1 y 100.000 caracteres.')}
          </p>
        ) : null}
      </section>
      <section className="fake-data-results" aria-labelledby="developer-results-title">
        <div className="fake-data-results__toolbar">
          <div>
            <p className="eyebrow">{tx('Listos para copiar')}</p>
            <h2 id="developer-results-title">
              {tx(selected.title)}
              <span className="fake-data-count mono">
                {isUuid ? uuids.length : text.length.toLocaleString(currentLocale())}
              </span>
            </h2>
          </div>
          <Button icon="copy" disabled={!output} onClick={() => void copy(output)}>
            {isUuid ? tx('Copiar todos') : tx('Copiar texto')}
          </Button>
        </div>
        <div className="panel fake-generator-result">
          {output ? (
            isUuid ? (
              <ol className="fake-generator-uuids">
                {uuids.map((uuid, index) => (
                  <li key={uuid}>
                    <span className="eyebrow">{String(index + 1).padStart(2, '0')}</span>
                    <code {...copyOnClick(() => void copy(uuid))}>{uuid}</code>
                    <Button
                      icon="copy"
                      aria-label={tx('Copiar UUID {{0}}', { 0: index + 1 })}
                      onClick={() => void copy(uuid)}
                    >
                      {tx('Copiar')}
                    </Button>
                  </li>
                ))}
              </ol>
            ) : (
              <>
                <Badge>
                  {tx('{{0}} caracteres', { 0: text.length.toLocaleString(currentLocale()) })}
                </Badge>
                <pre
                  {...copyOnClick(() => void copy(text))}
                  className="fake-generator-text fake-copyable"
                >
                  {text}
                </pre>
              </>
            )
          ) : (
            <div className="fake-generator-empty">
              <Icon name={selected.icon} size={30} />
              <h3>
                {isUuid ? tx('Tus próximos identificadores') : tx('Un espacio para tus ejemplos')}
              </h3>
              <p>
                {tx('Ajusta')} {isUuid ? tx('la cantidad') : tx('la longitud')} {tx('y pulsa')}{' '}
                {isUuid ? tx('Generar UUID') : tx('Generar texto')} {tx('para empezar.')}
              </p>
            </div>
          )}
        </div>
        <p className="sr-only" role="status">
          {output
            ? isUuid
              ? tx('{{0}} UUID generados.', { 0: uuids.length })
              : tx('{{0}} caracteres generados.', { 0: text.length })
            : ''}
        </p>
      </section>
    </div>
  );
}
