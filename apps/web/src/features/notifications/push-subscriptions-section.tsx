'use client';

import { assertNever } from '@projectu/core-domain';
import { formatDate, formatDateTime, getDictionary } from '@projectu/core-i18n';
import { pushSubscriptionLabelSchema, type Locale } from '@projectu/core-schemas';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useId, useState, type SyntheticEvent } from 'react';
import { displayTimeZone } from '../../lib/display-time-zone.ts';
import {
  ConfirmChange,
  FailureMessage,
  primaryButtonClassName,
  secondaryButtonClassName,
  type Submission,
} from '../auth/guarded-change.tsx';
import { checkTextField, problemOf, type FieldProblem } from '../auth/text-field-check.ts';
import { fieldErrorText, TextField } from '../auth/text-field.tsx';
import { subscribedDevices, type SubscribedDevice, type SubscribedDevices } from './push-device.ts';
import { pushApiErrorMessage, pushQueryKey } from './push-section.tsx';

const subscribedDevicesQueryKey = [...pushQueryKey, 'subscriptions'] as const;

/**
 * One change of a subscribed device. It stays pending until the list and the state of this device
 * are loaded again, also after a refusal: a device that is already gone then leaves the list.
 */
const useDeviceChange = <Input,>({
  locale,
  change,
}: {
  readonly locale: Locale;
  readonly change: (input: Input) => Promise<unknown>;
}) => {
  const queryClient = useQueryClient();
  const { status, error, mutate, reset } = useMutation({
    mutationFn: change,
    onSettled: () => queryClient.invalidateQueries({ queryKey: pushQueryKey }),
  });

  const submission = (): Submission => {
    switch (status) {
      case 'idle':
      case 'success':
        return { status: 'idle' };
      case 'pending':
        return { status: 'pending' };
      case 'error':
        return { status: 'failed', message: pushApiErrorMessage(error, locale) };
      default:
        return assertNever(status);
    }
  };

  return { mutate, reset, submission: submission() };
};

type RenameFormProps = {
  readonly locale: Locale;
  readonly device: SubscribedDevice;
  readonly rename: SubscribedDevices['rename'];
  readonly onClose: () => void;
};

/** Device name checked with the API's rule; submits the trimmed name. */
const RenameForm = ({ locale, device, rename, onClose }: RenameFormProps) => {
  const [label, setLabel] = useState(device.label);
  const [problem, setProblem] = useState<FieldProblem | null>(null);
  const { mutate, submission } = useDeviceChange({ locale, change: rename });
  const texts = getDictionary(locale).settings.notifications.devices;
  const pending = submission.status === 'pending';

  const submit = (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    const checked = checkTextField(pushSubscriptionLabelSchema, label);
    setProblem(problemOf(checked));
    if (checked.ok) mutate({ id: device.id, label: checked.value }, { onSuccess: onClose });
  };

  return (
    <form noValidate onSubmit={submit} className="flex flex-col gap-3">
      <TextField
        label={texts.labelLabel}
        hint={texts.labelHint}
        value={label}
        error={fieldErrorText({ problem, requiredText: texts.labelRequired, locale })}
        verbatim={false}
        onChange={setLabel}
      />
      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={pending} className={primaryButtonClassName}>
          {pending ? texts.saving : texts.save}
        </button>
        <button
          type="button"
          onClick={onClose}
          disabled={pending}
          className={secondaryButtonClassName}
        >
          {texts.cancel}
        </button>
      </div>
      <FailureMessage submission={submission} />
    </form>
  );
};

type ConfirmRemovalProps = {
  readonly locale: Locale;
  readonly device: SubscribedDevice;
  readonly remove: SubscribedDevices['remove'];
  readonly onCancel: () => void;
};

const ConfirmRemoval = ({ locale, device, remove, onCancel }: ConfirmRemovalProps) => {
  const { mutate, submission } = useDeviceChange({ locale, change: remove });
  const texts = getDictionary(locale).settings.notifications.devices;
  return (
    <ConfirmChange
      question={texts.removeConfirm({ label: device.label })}
      submitLabel={texts.removeSubmit}
      pendingLabel={texts.removing}
      cancelLabel={texts.cancel}
      submission={submission}
      prompt={null}
      onConfirm={() => {
        mutate(device.id);
      }}
      onCancel={onCancel}
    />
  );
};

type RowMode = 'view' | 'renaming' | 'confirming-removal';

type DeviceRowProps = {
  readonly locale: Locale;
  readonly device: SubscribedDevice;
  readonly devices: SubscribedDevices;
};

const DeviceRow = ({ locale, device, devices }: DeviceRowProps) => {
  const [mode, setMode] = useState<RowMode>('view');
  const texts = getDictionary(locale).settings.notifications.devices;
  const labelId = useId();
  const zoned = (iso: string) => ({ instant: new Date(iso), locale, timeZone: displayTimeZone });
  const backToView = () => {
    setMode('view');
  };

  const actions = () => {
    switch (mode) {
      case 'view':
        return (
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              aria-describedby={labelId}
              onClick={() => {
                setMode('renaming');
              }}
              className={secondaryButtonClassName}
            >
              {texts.rename}
            </button>
            <button
              type="button"
              aria-describedby={labelId}
              onClick={() => {
                setMode('confirming-removal');
              }}
              className={secondaryButtonClassName}
            >
              {texts.remove}
            </button>
          </div>
        );
      case 'renaming':
        return (
          <RenameForm
            locale={locale}
            device={device}
            rename={devices.rename}
            onClose={backToView}
          />
        );
      case 'confirming-removal':
        return (
          <ConfirmRemoval
            locale={locale}
            device={device}
            remove={devices.remove}
            onCancel={backToView}
          />
        );
      default:
        return assertNever(mode);
    }
  };

  return (
    <li aria-labelledby={labelId} className="flex flex-col gap-3 py-4">
      <div className="flex flex-col gap-1">
        <p id={labelId} className="font-semibold wrap-anywhere">
          {device.label}
        </p>
        {device.current && <p className="text-sm font-semibold text-success">{texts.current}</p>}
        <p className="text-sm text-muted">
          {texts.added({ date: formatDate(zoned(device.createdAt)) })}
          {' · '}
          {device.lastSuccessAt === null
            ? texts.neverDelivered
            : texts.lastDelivered({ date: formatDateTime(zoned(device.lastSuccessAt)) })}
        </p>
        <p className="text-sm wrap-anywhere text-muted">
          {texts.pushService({ host: device.endpointHost })}
        </p>
        {device.consecutiveFailures > 0 && (
          <p className="text-sm font-semibold text-accent">
            {texts.failing({ count: device.consecutiveFailures })}
          </p>
        )}
      </div>
      {actions()}
    </li>
  );
};

type PushSubscriptionsSectionProps = {
  readonly locale: Locale;
  /** The subscribed devices over the API; tests pass ones with a fake server. */
  readonly devices?: SubscribedDevices;
};

/**
 * Settings → Notifications: every device with Web Push on, with rename and remove
 * (features/settings-and-system.md). No step-up: a subscription grants no access.
 */
export const PushSubscriptionsSection = ({
  locale,
  devices = subscribedDevices,
}: PushSubscriptionsSectionProps) => {
  const texts = getDictionary(locale).settings.notifications.devices;
  const headingId = useId();
  const subscribed = useQuery({ queryKey: subscribedDevicesQueryKey, queryFn: devices.list });

  const list = () => {
    switch (subscribed.status) {
      case 'pending':
        return (
          <p role="status" className="text-muted">
            {texts.loading}
          </p>
        );
      case 'error':
        return (
          <p role="alert" className="text-sm text-accent">
            {pushApiErrorMessage(subscribed.error, locale)}
          </p>
        );
      case 'success':
        return subscribed.data.length === 0 ? (
          <p className="text-muted">{texts.empty}</p>
        ) : (
          <ul className="flex flex-col divide-y divide-border border-y border-border">
            {subscribed.data.map((device) => (
              <DeviceRow key={device.id} locale={locale} device={device} devices={devices} />
            ))}
          </ul>
        );
      default:
        return assertNever(subscribed);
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
    </section>
  );
};
