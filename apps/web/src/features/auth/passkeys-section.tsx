'use client';

import { assertNever } from '@projectu/core-domain';
import { formatDate, formatDateTime, getDictionary } from '@projectu/core-i18n';
import { passkeyNicknameSchema, type Locale, type Passkey } from '@projectu/core-schemas';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useId, useState, type ReactNode, type SyntheticEvent } from 'react';
import { displayTimeZone } from '../../lib/display-time-zone.ts';
import { ApiRequestError, unwrap } from '../../lib/unwrap.ts';
import { authErrorMessage } from './auth-error.ts';
import {
  authFlows,
  passkeyManagement,
  type AuthFlows,
  type FlowResult,
  type PasskeyManagement,
} from './auth-flows.ts';
import { useStepUp } from './step-up-prompt.tsx';
import { checkTextField, problemOf, type FieldProblem } from './text-field-check.ts';
import { fieldErrorText, TextField } from './text-field.tsx';

const passkeysQueryKey = ['auth', 'passkeys'] as const;

type Submission =
  | { readonly status: 'idle' }
  | { readonly status: 'pending' }
  | { readonly status: 'failed'; readonly message: string };

type Refresh = () => Promise<void>;

const primaryClassName =
  'min-h-11 rounded-md bg-fill px-4 font-semibold text-on-fill transition-opacity disabled:opacity-60';
const secondaryClassName =
  'min-h-11 rounded-md border border-border bg-surface px-4 font-semibold transition-opacity disabled:opacity-60';

const FailureMessage = ({ submission }: { readonly submission: Submission }) =>
  submission.status === 'failed' ? (
    <p role="alert" className="text-sm text-accent">
      {submission.message}
    </p>
  ) : null;

/**
 * Runs a step-up guarded change and reports how it ended: the list is refreshed after it is done
 * or refused (a refusal like `passkey-not-found` means the list is stale), never after the owner
 * cancelled the step-up.
 */
const useGuardedChange = ({
  locale,
  stepUp,
  refresh,
}: {
  readonly locale: Locale;
  readonly stepUp: AuthFlows['stepUp'];
  readonly refresh: Refresh;
}) => {
  const { run, prompt } = useStepUp({ locale, stepUp });
  const [submission, setSubmission] = useState<Submission>({ status: 'idle' });

  const change = async <Data,>(action: () => Promise<FlowResult<Data>>): Promise<boolean> => {
    setSubmission({ status: 'pending' });
    const result = await run(action);
    switch (result.status) {
      case 'cancelled':
        setSubmission({ status: 'idle' });
        return false;
      case 'failed':
        setSubmission({ status: 'failed', message: authErrorMessage(result.error, locale) });
        await refresh();
        return false;
      case 'done':
        await refresh();
        setSubmission({ status: 'idle' });
        return true;
      default:
        return assertNever(result);
    }
  };

  const reset = () => {
    setSubmission({ status: 'idle' });
  };

  return { change, reset, submission, prompt };
};

type NicknameFormProps = {
  readonly locale: Locale;
  readonly initial: string;
  readonly submitLabel: string;
  readonly pendingLabel: string;
  readonly submission: Submission;
  readonly prompt: ReactNode;
  readonly onSubmit: (nickname: string) => void;
  readonly onCancel: () => void;
};

/** Nickname input checked with the API's rule; submits the trimmed name. */
const NicknameForm = ({
  locale,
  initial,
  submitLabel,
  pendingLabel,
  submission,
  prompt,
  onSubmit,
  onCancel,
}: NicknameFormProps) => {
  const [nickname, setNickname] = useState(initial);
  const [problem, setProblem] = useState<FieldProblem | null>(null);
  const { fields, validation, security } = getDictionary(locale).auth;
  const pending = submission.status === 'pending';

  const submit = (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    const checked = checkTextField(passkeyNicknameSchema, nickname);
    setProblem(problemOf(checked));
    if (checked.ok) onSubmit(checked.value);
  };

  return (
    <form noValidate onSubmit={submit} className="flex flex-col gap-3">
      <TextField
        label={fields.nicknameLabel}
        hint={fields.nicknameHint}
        value={nickname}
        error={fieldErrorText({ problem, requiredText: validation.nicknameRequired, locale })}
        verbatim={false}
        onChange={setNickname}
      />
      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={pending} className={primaryClassName}>
          {pending ? pendingLabel : submitLabel}
        </button>
        <button type="button" onClick={onCancel} disabled={pending} className={secondaryClassName}>
          {security.passkeys.cancel}
        </button>
      </div>
      {prompt}
      <FailureMessage submission={submission} />
    </form>
  );
};

type RowMode = 'view' | 'renaming' | 'confirming-removal';

type PasskeyRowProps = {
  readonly locale: Locale;
  readonly passkey: Passkey;
  /** `false` for the only passkey: the server refuses to remove it, so it is not offered. */
  readonly removable: boolean;
  readonly management: PasskeyManagement;
  readonly stepUp: AuthFlows['stepUp'];
  readonly refresh: Refresh;
};

const PasskeyRow = ({
  locale,
  passkey,
  removable,
  management,
  stepUp,
  refresh,
}: PasskeyRowProps) => {
  const [mode, setMode] = useState<RowMode>('view');
  const { change, reset, submission, prompt } = useGuardedChange({ locale, stepUp, refresh });
  const texts = getDictionary(locale).auth.security.passkeys;
  const nicknameId = useId();
  const pending = submission.status === 'pending';
  const zoned = (iso: string) => ({ instant: new Date(iso), locale, timeZone: displayTimeZone });

  const switchTo = (next: RowMode) => {
    reset();
    setMode(next);
  };

  const rename = async (nickname: string) => {
    if (await change(() => management.rename({ id: passkey.id, nickname }))) setMode('view');
  };

  const remove = () => change(() => management.remove(passkey.id));

  return (
    <li aria-labelledby={nicknameId} className="flex flex-col gap-3 py-4">
      <div className="flex flex-col gap-1">
        <p id={nicknameId} className="font-semibold">
          {passkey.nickname}
        </p>
        <p className="text-sm text-muted">
          {texts.added({ date: formatDate(zoned(passkey.createdAt)) })}
          {' · '}
          {passkey.lastUsedAt === null
            ? texts.neverUsed
            : texts.lastUsed({ date: formatDateTime(zoned(passkey.lastUsedAt)) })}
        </p>
        {!removable && <p className="text-sm text-muted">{texts.onlyPasskey}</p>}
      </div>

      {mode === 'view' && (
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => {
              switchTo('renaming');
            }}
            className={secondaryClassName}
          >
            {texts.rename}
          </button>
          {removable && (
            <button
              type="button"
              onClick={() => {
                switchTo('confirming-removal');
              }}
              className={secondaryClassName}
            >
              {texts.remove}
            </button>
          )}
        </div>
      )}

      {mode === 'renaming' && (
        <NicknameForm
          locale={locale}
          initial={passkey.nickname}
          submitLabel={texts.save}
          pendingLabel={texts.saving}
          submission={submission}
          prompt={prompt}
          onSubmit={(nickname) => void rename(nickname)}
          onCancel={() => {
            switchTo('view');
          }}
        />
      )}

      {mode === 'confirming-removal' && (
        <div className="flex flex-col gap-3">
          <p>{texts.removeConfirm({ nickname: passkey.nickname })}</p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => void remove()}
              disabled={pending}
              className={primaryClassName}
            >
              {pending ? texts.removing : texts.removeSubmit}
            </button>
            <button
              type="button"
              onClick={() => {
                switchTo('view');
              }}
              disabled={pending}
              className={secondaryClassName}
            >
              {texts.cancel}
            </button>
          </div>
          {prompt}
          <FailureMessage submission={submission} />
        </div>
      )}
    </li>
  );
};

type AddPasskeyProps = {
  readonly locale: Locale;
  readonly add: PasskeyManagement['add'];
  readonly stepUp: AuthFlows['stepUp'];
  readonly refresh: Refresh;
};

const AddPasskey = ({ locale, add, stepUp, refresh }: AddPasskeyProps) => {
  const [open, setOpen] = useState(false);
  const [addedNotice, setAddedNotice] = useState(false);
  const { change, reset, submission, prompt } = useGuardedChange({ locale, stepUp, refresh });
  const texts = getDictionary(locale).auth.security.passkeys;

  const submit = async (nickname: string) => {
    if (!(await change(() => add(nickname)))) return;
    setOpen(false);
    setAddedNotice(true);
  };

  return (
    <div className="flex flex-col gap-3">
      {open ? (
        <>
          <p className="text-muted">{texts.addIntro}</p>
          <NicknameForm
            locale={locale}
            initial=""
            submitLabel={texts.addSubmit}
            pendingLabel={texts.addPending}
            submission={submission}
            prompt={prompt}
            onSubmit={(nickname) => void submit(nickname)}
            onCancel={() => {
              reset();
              setOpen(false);
            }}
          />
        </>
      ) : (
        <button
          type="button"
          onClick={() => {
            setAddedNotice(false);
            setOpen(true);
          }}
          className={`${primaryClassName} self-start`}
        >
          {texts.add}
        </button>
      )}
      <p role="status" className="text-sm text-muted">
        {addedNotice ? texts.addDone : ''}
      </p>
    </div>
  );
};

const loadErrorText = (error: Error, locale: Locale): string =>
  error instanceof ApiRequestError
    ? authErrorMessage(error.error, locale)
    : getDictionary(locale).auth.errors.unexpected;

type PasskeysSectionProps = {
  readonly locale: Locale;
  /** Passkey API calls and the add ceremony; tests pass fakes, the page uses the browser's. */
  readonly management?: PasskeyManagement;
  readonly stepUp?: AuthFlows['stepUp'];
};

/**
 * Settings → Security: the registered passkeys with add, rename and remove (features/auth.md).
 * Every change goes through the step-up prompt; the only passkey cannot be removed.
 */
export const PasskeysSection = ({
  locale,
  management = passkeyManagement,
  stepUp = authFlows.stepUp,
}: PasskeysSectionProps) => {
  const texts = getDictionary(locale).auth.security.passkeys;
  const headingId = useId();
  const queryClient = useQueryClient();
  const passkeys = useQuery({
    queryKey: passkeysQueryKey,
    queryFn: () => unwrap(management.list()),
  });
  const refresh = () => queryClient.invalidateQueries({ queryKey: passkeysQueryKey });

  const list = () => {
    switch (passkeys.status) {
      case 'pending':
        return (
          <p role="status" className="text-muted">
            {texts.loading}
          </p>
        );
      case 'error':
        return (
          <p role="alert" className="text-sm text-accent">
            {loadErrorText(passkeys.error, locale)}
          </p>
        );
      case 'success': {
        const registered = passkeys.data.passkeys;
        return (
          <ul className="flex flex-col divide-y divide-border border-y border-border">
            {registered.map((passkey) => (
              <PasskeyRow
                key={passkey.id}
                locale={locale}
                passkey={passkey}
                removable={registered.length > 1}
                management={management}
                stepUp={stepUp}
                refresh={refresh}
              />
            ))}
          </ul>
        );
      }
      default:
        return assertNever(passkeys);
    }
  };

  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h2 id={headingId} className="text-lg font-semibold">
          {texts.title}
        </h2>
        <p className="text-muted">{texts.intro}</p>
      </div>
      {list()}
      <AddPasskey locale={locale} add={management.add} stepUp={stepUp} refresh={refresh} />
    </section>
  );
};
