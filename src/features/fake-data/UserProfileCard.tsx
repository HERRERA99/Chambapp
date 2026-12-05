import { copyOnClick } from './copyOnClick';
import { Button, IconButton } from '../../shared/ui/Button';
import { Badge } from '../../shared/ui/Panel';
import { fakeDataToText } from './fakeData.model';
import type { FakeDataField, FakeDataRecord } from './fakeData.model';
import './user-profile.css';
import { msg, tx } from '../../i18n/tx';

const profileFields = [
  { key: 'dni', label: 'DOI', span: 3 },
  { key: 'firstName', label: msg('Nombre'), span: 3 },
  { key: 'firstSurname', label: msg('Primer apellido'), span: 3 },
  { key: 'secondSurname', label: msg('Segundo apellido'), span: 3 },
  { key: 'fullName', label: msg('Nombre completo'), span: 6 },
  { key: 'surnames', label: msg('Apellidos'), span: 3 },
  { key: 'birthDate', label: msg('Fecha de nacimiento'), span: 3 },
  { key: 'email', label: msg('Email'), span: 6 },
  { key: 'phone', label: msg('Teléfono'), span: 2 },
  { key: 'passport', label: msg('Pasaporte'), span: 2 },
  { key: 'socialSecurity', label: msg('Seguridad social'), span: 2 },
  { key: 'address', label: msg('Dirección'), span: 4 },
  { key: 'postalCode', label: 'CP', span: 2 },
  { key: 'city', label: msg('Municipio'), span: 3 },
  { key: 'province', label: msg('Provincia'), span: 3 },
  { key: 'fullAddress', label: msg('Dirección completa'), span: 12 },
  { key: 'username', label: msg('Nombre de usuario'), span: 6 },
  { key: 'password', label: msg('Contraseña de prueba'), span: 6 },
  { key: 'cardNumber', label: msg('Número de tarjeta'), span: 3 },
  { key: 'cardExpiry', label: msg('Caducidad'), span: 2 },
  { key: 'cardCvc', label: 'CVV', span: 1 },
  { key: 'iban', label: 'IBAN', span: 4 },
  { key: 'bic', label: msg('BIC (SWIFT)'), span: 2 },
] as const;

const textFields = new Set([
  'firstName',
  'firstSurname',
  'secondSurname',
  'fullName',
  'surnames',
  'address',
  'city',
  'province',
  'fullAddress',
  'profession',
  'country',
  'holder',
  'bankName',
]);

type ProfileCardProps = {
  record: FakeDataRecord;
  index: number;
  onCopy: (value: string, message?: string) => Promise<void>;
  onRegenerate: () => void;
};

function ProfileField({
  field,
  index,
  onCopy,
  span = 3,
}: {
  field: FakeDataField;
  span?: number;
} & Pick<ProfileCardProps, 'index' | 'onCopy'>) {
  const emailAt = field.key === 'email' ? field.value.lastIndexOf('@') : -1;

  return (
    <div
      className={`fake-user-profile__field fake-user-profile__field--${span} fake-user-profile__field--${field.key}`}
    >
      <dt>
        <span>{tx(field.label)}</span>
        <IconButton
          icon="copy"
          label={tx('Copiar {{0}} de la ficha {{1}}', {
            0: field.label.toLowerCase(),
            1: index + 1,
          })}
          onClick={() => void onCopy(field.value, `${field.label}: copiado.`)}
        />
      </dt>
      <dd
        {...copyOnClick(() => void onCopy(field.value, `${field.label}: copiado.`))}
        className={`fake-copyable ${textFields.has(field.key) ? '' : 'mono'}`}
      >
        {emailAt > 0 ? (
          <>
            {field.value.slice(0, emailAt)}
            <wbr />
            <span className="fake-user-profile__email-domain">{field.value.slice(emailAt)}</span>
          </>
        ) : (
          field.value
        )}
      </dd>
    </div>
  );
}

export function UserProfileCard({ record, index, onCopy, onRegenerate }: ProfileCardProps) {
  const primaryKeys = new Set<string>(profileFields.map((field) => field.key));
  const additionalFields = record.fields.filter((field) => !primaryKeys.has(field.key));

  return (
    <article
      className="panel fake-user-profile"
      aria-label={tx('Ficha {{0}}: {{1}}', { 0: index + 1, 1: record.title })}
    >
      <header className="fake-user-profile__header">
        <div className="fake-user-profile__heading">
          <span className="eyebrow">
            {tx('Ficha {{0}}', { 0: String(index + 1).padStart(2, '0') })}
          </span>
          <h3>{tx('Perfil de usuario')}</h3>
          <Badge tone="accent">{tx('Ficticio')}</Badge>
        </div>
        <div className="fake-user-profile__actions">
          <Button
            icon="copy"
            onClick={() => void onCopy(fakeDataToText([record]), 'Ficha copiada.')}
          >
            {tx('Copiar ficha')}
          </Button>
          <Button
            icon="refresh"
            variant="primary"
            aria-label={tx('Regenerar ficha {{0}}', { 0: index + 1 })}
            onClick={onRegenerate}
          >
            {tx('Nuevo perfil')}
          </Button>
        </div>
      </header>

      <dl className="fake-user-profile__fields">
        {profileFields.map(({ key, label, span }) => {
          const field = record.fields.find((item) => item.key === key);
          return field ? (
            <ProfileField
              key={key}
              field={{ ...field, label }}
              span={span}
              index={index}
              onCopy={onCopy}
            />
          ) : null;
        })}
      </dl>

      {additionalFields.length > 0 ? (
        <details className="fake-user-profile__more">
          <summary>{tx('Más datos del perfil')}</summary>
          <dl className="fake-user-profile__fields">
            {additionalFields.map((field) => (
              <ProfileField key={field.key} field={field} index={index} onCopy={onCopy} />
            ))}
          </dl>
        </details>
      ) : null}
    </article>
  );
}
