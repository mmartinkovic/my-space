import { useId } from 'react';

type CodeAreaProps = {
  readonly label: string;
  readonly hint: string;
  readonly value: string;
  readonly error: string | null;
  readonly onChange: (value: string) => void;
};

/**
 * Multi-line field of the encoders, typed exactly as given: no auto-capitalisation, correction or
 * spell check, and the browser does not remember what was entered (it may be a token).
 */
export const CodeArea = ({ label, hint, value, error, onChange }: CodeAreaProps) => {
  const id = useId();
  const hintId = `${id}-hint`;
  const errorId = `${id}-error`;
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="font-semibold">
        {label}
      </label>
      <textarea
        id={id}
        value={value}
        onChange={(event) => {
          onChange(event.target.value);
        }}
        rows={5}
        autoComplete="off"
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        aria-invalid={error !== null}
        aria-describedby={error === null ? hintId : `${hintId} ${errorId}`}
        className="min-h-24 rounded-md border border-border bg-surface px-3 py-2 font-mono text-text break-all"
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
