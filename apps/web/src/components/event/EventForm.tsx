'use client';

import { useRef, useState, type CSSProperties } from 'react';
import {
  buildRRule,
  selectionFromRRule,
  type RepeatSelection,
  type EndRepeatSelection,
} from '@planpal/recurrence';
import type { Visibility } from '@planpal/types';
import { theme } from '@planpal/ui';
import { Button } from '../Button';
import { Text } from '../Text';

/**
 * Create or edit a master event on web (T28, §P9).
 *
 * The RRULE is built by `@planpal/recurrence.buildRRule` — the same function
 * the mobile form calls. That is the whole point of moving it into the package
 * (AD-3): two forms, one rule builder, and a round-trip test against the parser
 * standing behind both.
 */

export interface EventFormValues {
  title: string;
  description: string | null;
  localStart: string;
  localEnd: string;
  timezoneId: string;
  recurrenceRule: string | null;
  isVariableSchedule: boolean;
  visibility: Visibility;
}

interface EventFormProps {
  timezoneId: string;
  initial?: Partial<EventFormValues> & { date?: string };
  onSubmit: (values: EventFormValues) => Promise<void> | void;
  onCancel: () => void;
  submitting?: boolean;
}

/** `custom` is a stored rule the options below cannot express. It is only ever kept. */
type FormRepeat = RepeatSelection | 'custom';

const REPEAT_OPTIONS: { value: RepeatSelection; label: string }[] = [
  { value: 'none', label: 'Does not repeat' },
  { value: 'daily', label: 'Daily' },
  { value: 'weekly', label: 'Weekly' },
  { value: 'biweekly', label: 'Every 2 weeks' },
  { value: 'monthly', label: 'Monthly' },
  { value: 'yearly', label: 'Yearly' },
  { value: 'variable', label: 'Variable schedule' },
];

// `shared_select` is disabled rather than removed: the contract supports it,
// but honouring it needs a `sharedWith` list and there is no friend picker to
// build one (the friend graph is M6). Offering it would silently create an
// event shared with nobody, which is worse than not offering it — the same
// reasoning as the disabled OAuth buttons on the sign-in screens.
//
// `shared_all` is disabled for the same reason. It needs no list, but no user
// can connect to a friend yet (request and accept are not built) and event
// access is owner-only, so it too would save an event shared with nobody. An
// event that already carries a disabled value keeps it selectable (see the
// `<option>` below), so editing a seeded or API-created event does not leave
// it on a choice the user could never pick again.
const VISIBILITY_OPTIONS = [
  { value: 'private', label: 'Private', disabled: false },
  { value: 'shared_all', label: 'All friends (needs friend connections — M6)', disabled: true },
  { value: 'shared_select', label: 'Select friends (needs the friend list — M6)', disabled: true },
  { value: 'sensitive_public', label: 'Busy (time only)', disabled: false },
];

/** `2026-09-07T09:00:00` -> `09:00`, the value a `type="time"` input wants. */
function timeOf(localDateTime: string | undefined): string {
  return localDateTime === undefined ? '' : localDateTime.slice(11, 16);
}

const DAY_MS = 86_400_000;

/** Whole days from `a` to `b` (both `YYYY-MM-DD`). UTC, so DST never shifts the count. */
function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / DAY_MS);
}

/** A real `YYYY-MM-DD` date that parses. */
function isValidDate(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(`${value}T00:00:00Z`));
}

/** `date` moved by `days`, as `YYYY-MM-DD`. Calendar arithmetic only, no time zone. */
function addDays(date: string, days: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
}

/** The repeat controls that describe the event being edited. */
function initialRepeat(initial: EventFormProps['initial']): {
  repeat: FormRepeat;
  endRepeat: EndRepeatSelection;
  endDate: string;
  count: string;
} {
  const none = { endRepeat: 'never' as const, endDate: '', count: '' };
  if (initial?.isVariableSchedule === true) return { repeat: 'variable', ...none };
  const rule = initial?.recurrenceRule ?? null;
  if (rule === null) return { repeat: 'none', ...none };
  const selection = selectionFromRRule(rule);
  if (selection === null) return { repeat: 'custom', ...none };
  return {
    repeat: selection.repeat,
    endRepeat: selection.endRepeat,
    endDate: selection.endDate ?? '',
    count: String(selection.count ?? ''),
  };
}

export function EventForm({ timezoneId, initial, onSubmit, onCancel, submitting }: EventFormProps) {
  const [title, setTitle] = useState(initial?.title ?? '');
  const [description, setDescription] = useState(initial?.description ?? '');
  // Seeded from the initial event, not left blank. `submit` requires both
  // times, so an edit form that does not seed them refuses to save and says
  // nothing about why — and forcing a retype invites a typo that silently
  // reschedules an event the user only meant to rename.
  const [date, setDate] = useState(initial?.date ?? initial?.localStart?.slice(0, 10) ?? '');
  // The end day is its own field, filled from the event when editing so an event
  // that crosses midnight keeps its end day. Moving the start day moves it by the
  // same number of days, so it follows until the user picks another end day.
  const [eventEndDate, setEventEndDate] = useState(
    initial?.localEnd?.slice(0, 10) ?? initial?.date ?? initial?.localStart?.slice(0, 10) ?? '',
  );
  // Until the user edits the end date themselves it follows the start date.
  const [endEdited, setEndEdited] = useState(false);
  const lastValidStart = useRef(isValidDate(date) ? date : '');
  const [startTime, setStartTime] = useState(timeOf(initial?.localStart));
  const [endTime, setEndTime] = useState(timeOf(initial?.localEnd));
  // Seeded for the same reason as the times. The update writes every field it is
  // sent, so a form that opened on "Does not repeat" turned a series into a
  // one-off when the user only renamed it.
  const [stored] = useState(() => initialRepeat(initial));
  const [repeat, setRepeat] = useState<FormRepeat>(stored.repeat);
  const [endRepeat, setEndRepeat] = useState<EndRepeatSelection>(stored.endRepeat);
  const [endDate, setEndDate] = useState(stored.endDate);
  const [count, setCount] = useState(stored.count);
  const [visibility, setVisibility] = useState<Visibility>(initial?.visibility ?? 'private');
  const [error, setError] = useState<string | null>(null);

  function changeStartDate(next: string) {
    // Only a valid date moves the end. A cleared or half-typed date leaves it
    // alone, and the last valid start stays the reference for the offset.
    if (isValidDate(next)) {
      if (!endEdited) {
        const from = lastValidStart.current;
        if (from !== '' && isValidDate(eventEndDate)) {
          setEventEndDate(addDays(eventEndDate, daysBetween(from, next)));
        } else if (eventEndDate === '') {
          setEventEndDate(next);
        }
      }
      lastValidStart.current = next;
    }
    setDate(next);
  }

  function submit() {
    if (
      title.trim() === '' ||
      date === '' ||
      eventEndDate === '' ||
      startTime === '' ||
      endTime === ''
    ) {
      setError('Title, date and both times are required.');
      return;
    }
    // Same format on both sides, so string order is time order.
    if (`${eventEndDate}T${endTime}` <= `${date}T${startTime}`) {
      setError('The end must be after the start.');
      return;
    }
    setError(null);
    void onSubmit({
      title: title.trim(),
      description: description.trim() === '' ? null : description.trim(),
      localStart: `${date}T${startTime}:00`,
      localEnd: `${eventEndDate}T${endTime}:00`,
      // The times shown are wall times in the event's own zone, not the browser's.
      timezoneId: initial?.timezoneId ?? timezoneId,
      recurrenceRule:
        repeat === 'custom'
          ? (initial?.recurrenceRule ?? null)
          : buildRRule({ repeat, endRepeat, endDate, count }),
      isVariableSchedule: repeat === 'variable',
      visibility,
    });
  }

  return (
    <form
      style={formStyle}
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <label style={labelStyle}>
        Title
        <input
          style={inputStyle}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          aria-label="Title"
        />
      </label>

      <label style={labelStyle}>
        Description
        <textarea
          style={inputStyle}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          aria-label="Description"
        />
      </label>

      <label style={labelStyle}>
        Date
        <input
          style={inputStyle}
          type="date"
          value={date}
          onChange={(e) => changeStartDate(e.target.value)}
          aria-label="Date"
        />
      </label>

      <label style={labelStyle}>
        Start time
        <input
          style={inputStyle}
          type="time"
          value={startTime}
          onChange={(e) => setStartTime(e.target.value)}
          aria-label="Start time"
        />
      </label>

      <label style={labelStyle}>
        End date
        <input
          style={inputStyle}
          type="date"
          value={eventEndDate}
          onChange={(e) => {
            setEndEdited(true);
            setEventEndDate(e.target.value);
          }}
          aria-label="End date"
        />
      </label>

      <label style={labelStyle}>
        End time
        <input
          style={inputStyle}
          type="time"
          value={endTime}
          onChange={(e) => setEndTime(e.target.value)}
          aria-label="End time"
        />
      </label>

      <label style={labelStyle}>
        Repeats
        <select
          style={inputStyle}
          value={repeat}
          onChange={(e) => setRepeat(e.target.value as FormRepeat)}
          aria-label="Repeats"
        >
          {stored.repeat === 'custom' ? (
            <option value="custom">Custom (keep the current rule)</option>
          ) : null}
          {REPEAT_OPTIONS.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      </label>

      {repeat !== 'none' && repeat !== 'variable' && repeat !== 'custom' ? (
        <>
          <label style={labelStyle}>
            Ends
            <select
              style={inputStyle}
              value={endRepeat}
              onChange={(e) => setEndRepeat(e.target.value as EndRepeatSelection)}
              aria-label="Ends"
            >
              <option value="never">Never</option>
              <option value="ondate">On date</option>
              <option value="aftercount">After N occurrences</option>
            </select>
          </label>

          {endRepeat === 'ondate' ? (
            <input
              style={inputStyle}
              type="date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              aria-label="Repeat until"
            />
          ) : null}
          {endRepeat === 'aftercount' ? (
            <input
              style={inputStyle}
              type="number"
              min={1}
              value={count}
              onChange={(e) => setCount(e.target.value)}
              aria-label="Occurrence count"
            />
          ) : null}
        </>
      ) : null}

      <label style={labelStyle}>
        Visibility
        <select
          style={inputStyle}
          value={visibility}
          onChange={(e) => setVisibility(e.target.value as Visibility)}
          aria-label="Visibility"
        >
          {VISIBILITY_OPTIONS.map((o) => (
            <option
              key={o.value}
              value={o.value}
              disabled={o.disabled && o.value !== initial?.visibility}
            >
              {o.label}
            </option>
          ))}
        </select>
      </label>

      {error === null ? null : (
        <Text color="danger" size="sm">
          {error}
        </Text>
      )}

      <div style={actionsStyle}>
        <Button label="Save event" onPress={submit} loading={submitting} />
        <Button label="Cancel" variant="secondary" onPress={onCancel} />
      </div>
    </form>
  );
}

const formStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: theme.spacing.sm,
  maxWidth: 480,
};

const labelStyle: CSSProperties = {
  color: theme.colors.textSecondary,
  display: 'flex',
  flexDirection: 'column',
  fontFamily: theme.typography.fontFamily.sans,
  fontSize: theme.typography.fontSize.sm,
  gap: 4,
};

const inputStyle: CSSProperties = {
  backgroundColor: theme.colors.bgMuted,
  border: `1px solid ${theme.colors.border}`,
  borderRadius: theme.radius.md,
  color: theme.colors.textPrimary,
  fontFamily: theme.typography.fontFamily.sans,
  fontSize: theme.typography.fontSize.md,
  padding: theme.spacing.xs,
};

const actionsStyle: CSSProperties = {
  display: 'flex',
  gap: theme.spacing.sm,
};
