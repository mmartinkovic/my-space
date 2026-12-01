import { getDictionary } from '@projectu/core-i18n';
import type { Locale } from '@projectu/core-schemas';
import { useId } from 'react';
import type { FieldProblem } from './text-field-check.ts';

type TextFieldProps = {
  readonly label: string;
  readonly hint: string;
  readonly value: string;
  readonly error: string | null;
  /** Typed exactly as given (a token or code): no auto-capitalisation or spell check. */
  readonly verbatim: boolean;
  readonly onChange: (value: string) => void;
};

/** Labelled text input of the auth forms, with a hint and the field's validation message. */
export const TextField = ({ label, hint, value, error, verbatim, onChange }: TextFieldProps) => {
  const id = useId();
  const hintId = `${id}-hint`;
  const errorId = `${id}-error`;
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="font-semibold">
        {label}
      </label>
      <input
        id={id}
        value={value}
        onChange={(event) => {
          onChange(event.target.value);
        }}
        autoComplete="off"
        autoCapitalize={verbatim ? 'none' : 'sentences'}
        spellCheck={!verbatim}
        aria-invalid={error !== null}
        aria-describedby={error === null ? hintId : `${hintId} ${errorId}`}
        className="min-h-11 rounded-md border border-border bg-surface px-3 text-text"
      />
      <p id={hintId} className="text-sm text-muted">
        {hint}
      </p>
      {error !== null && (
        <p id={errorId} className="text-sm text-accent">
          {error}
        </p>
      )}
    </div>
  );
};

/** The message for a field problem: the field's own "required" text, or the shared length text. */
export const fieldErrorText = ({
  problem,
  requiredText,
  locale,
}: {
  problem: FieldProblem | null;
  requiredText: string;
  locale: Locale;
}): string | null => {
  if (problem === null) return null;
  return problem.kind === 'required'
    ? requiredText
    : getDictionary(locale).auth.validation.tooLong({ max: problem.max });
};
