import { useId, type ReactNode } from 'react';

interface FieldFrameProps {
  label: string;
  error?: string;
  hint?: string;
  required?: boolean;
  id?: string;
  children: (aria: {
    id: string;
    'aria-describedby': string | undefined;
    'aria-invalid': boolean;
    'aria-required': boolean;
  }) => ReactNode;
}

/** Label, optional hint, control and error message, wired together for assistive technology. */
export function FieldFrame({ label, error, hint, required, id, children }: FieldFrameProps) {
  const autoId = useId();
  const fieldId = id ?? autoId;
  const hintId = hint ? `${fieldId}-hint` : undefined;
  const errorId = error ? `${fieldId}-error` : undefined;
  const describedBy = [hintId, errorId].filter(Boolean).join(' ') || undefined;

  return (
    <div className={`field${error ? ' field-invalid' : ''}`}>
      <label htmlFor={fieldId}>
        {label}
        {required && <span aria-hidden="true"> *</span>}
      </label>
      {hint && (
        <p id={hintId} className="hint">
          {hint}
        </p>
      )}
      {children({
        id: fieldId,
        'aria-describedby': describedBy,
        'aria-invalid': !!error,
        'aria-required': !!required,
      })}
      {error && (
        <p id={errorId} className="field-error" role="alert">
          <span aria-hidden="true">! </span>
          {error}
        </p>
      )}
    </div>
  );
}

interface CommonProps {
  label: string;
  error?: string;
  hint?: string;
  required?: boolean;
  id?: string;
}

export function TextField({
  label,
  error,
  hint,
  required,
  id,
  ...input
}: CommonProps & Omit<React.InputHTMLAttributes<HTMLInputElement>, 'id' | 'required'>) {
  return (
    <FieldFrame label={label} error={error} hint={hint} required={required} id={id}>
      {(aria) => <input {...aria} {...input} />}
    </FieldFrame>
  );
}

export function TextAreaField({
  label,
  error,
  hint,
  required,
  id,
  ...input
}: CommonProps & Omit<React.TextareaHTMLAttributes<HTMLTextAreaElement>, 'id' | 'required'>) {
  return (
    <FieldFrame label={label} error={error} hint={hint} required={required} id={id}>
      {(aria) => <textarea rows={4} {...aria} {...input} />}
    </FieldFrame>
  );
}

export interface Option {
  value: string;
  label: string;
}

export function SelectField({
  label,
  error,
  hint,
  required,
  id,
  options,
  placeholder,
  ...input
}: CommonProps & {
  options: Option[];
  placeholder?: string;
} & Omit<React.SelectHTMLAttributes<HTMLSelectElement>, 'id' | 'required'>) {
  return (
    <FieldFrame label={label} error={error} hint={hint} required={required} id={id}>
      {(aria) => (
        <select {...aria} {...input}>
          {placeholder !== undefined && <option value="">{placeholder}</option>}
          {options.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      )}
    </FieldFrame>
  );
}

export function CheckboxField({
  label,
  error,
  hint,
  id,
  ...input
}: Omit<CommonProps, 'required'> &
  Omit<React.InputHTMLAttributes<HTMLInputElement>, 'id' | 'type'>) {
  return (
    <FieldFrame label="" error={error} hint={hint} id={id}>
      {(aria) => (
        <div className="checkbox-row">
          <input type="checkbox" {...aria} {...input} />
          <label htmlFor={aria.id}>{label}</label>
        </div>
      )}
    </FieldFrame>
  );
}

/** A group of related checkboxes with one legend. */
export function CheckboxGroup({
  legend,
  options,
  selected,
  onChange,
  error,
}: {
  legend: string;
  options: Option[];
  selected: string[];
  onChange: (next: string[]) => void;
  error?: string;
}) {
  const groupId = useId();
  const errorId = error ? `${groupId}-error` : undefined;
  return (
    <fieldset aria-describedby={errorId} className="fieldset">
      <legend>{legend}</legend>
      <div className="check-grid">
        {options.map((option) => {
          const id = `${groupId}-${option.value}`;
          const checked = selected.includes(option.value);
          return (
            <div key={option.value} className="checkbox-row">
              <input
                id={id}
                type="checkbox"
                checked={checked}
                onChange={() =>
                  onChange(
                    checked
                      ? selected.filter((value) => value !== option.value)
                      : [...selected, option.value],
                  )
                }
              />
              <label htmlFor={id}>{option.label}</label>
            </div>
          );
        })}
      </div>
      {error && (
        <p id={errorId} className="field-error" role="alert">
          <span aria-hidden="true">! </span>
          {error}
        </p>
      )}
    </fieldset>
  );
}
