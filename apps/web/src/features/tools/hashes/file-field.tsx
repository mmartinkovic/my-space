import { useId } from 'react';

type FileFieldProps = {
  readonly label: string;
  readonly hint: string;
  readonly error: string | null;
  readonly onChange: (file: File | null) => void;
};

/** Picker of one local file. The browser shows the name of the chosen file itself. */
export const FileField = ({ label, hint, error, onChange }: FileFieldProps) => {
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
        type="file"
        onClick={(event) => {
          // Without this the browser reports no change when the same file is chosen again, for
          // example after it was edited.
          event.currentTarget.value = '';
          onChange(null);
        }}
        onChange={(event) => {
          onChange(event.target.files?.[0] ?? null);
        }}
        aria-invalid={error !== null}
        aria-describedby={error === null ? hintId : `${hintId} ${errorId}`}
        className="min-h-11 w-full rounded-md border border-border bg-surface px-3 py-2 text-text"
      />
      <p id={hintId} className="text-sm text-muted">
        {hint}
      </p>
      {error !== null && (
        <p id={errorId} role="alert" className="text-sm text-accent">
          {error}
        </p>
      )}
    </div>
  );
};
