import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { EventForm } from './EventForm';

afterEach(cleanup);

describe('EventForm', () => {
  it('submits a recurring master with the rule the selection implies', async () => {
    // The rule string is built by `@planpal/recurrence.buildRRule`, which is
    // round-trip tested against the parser. What this asserts is that the form
    // feeds it the selection the user actually made.
    const onSubmit = vi.fn().mockResolvedValue(undefined);
    render(<EventForm timezoneId="America/New_York" onSubmit={onSubmit} onCancel={() => {}} />);

    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Weekly standup' } });
    fireEvent.change(screen.getByLabelText('Date'), { target: { value: '2026-09-07' } });
    fireEvent.change(screen.getByLabelText('Start time'), { target: { value: '09:00' } });
    fireEvent.change(screen.getByLabelText('End time'), { target: { value: '09:30' } });
    fireEvent.change(screen.getByLabelText('Repeats'), { target: { value: 'weekly' } });

    fireEvent.click(screen.getByRole('button', { name: 'Save event' }));

    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(onSubmit.mock.calls[0]![0]).toMatchObject({
      title: 'Weekly standup',
      localStart: '2026-09-07T09:00:00',
      localEnd: '2026-09-07T09:30:00',
      timezoneId: 'America/New_York',
      recurrenceRule: 'FREQ=WEEKLY',
      isVariableSchedule: false,
    });
  });

  it('sends no recurrenceRule for a one-off', () => {
    const onSubmit = vi.fn().mockResolvedValue(undefined);
    render(<EventForm timezoneId="America/New_York" onSubmit={onSubmit} onCancel={() => {}} />);

    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Dentist' } });
    fireEvent.change(screen.getByLabelText('Date'), { target: { value: '2026-09-07' } });
    fireEvent.change(screen.getByLabelText('Start time'), { target: { value: '09:00' } });
    fireEvent.change(screen.getByLabelText('End time'), { target: { value: '09:30' } });

    fireEvent.click(screen.getByRole('button', { name: 'Save event' }));

    expect(onSubmit.mock.calls[0]![0]).toMatchObject({ recurrenceRule: null });
  });

  it('is submittable straight away when editing, without re-entering the times', async () => {
    // The edit route seeds an existing event. If the times are not seeded with
    // it the form silently refuses to save — the button does nothing and says
    // nothing — and a user who retypes them can mistype and reschedule an
    // event they only meant to rename.
    const onSubmit = vi.fn().mockResolvedValue(undefined);
    render(
      <EventForm
        timezoneId="America/New_York"
        initial={{
          title: 'Weekly standup',
          localStart: '2026-09-07T09:00:00',
          localEnd: '2026-09-07T09:30:00',
          date: '2026-09-07',
        }}
        onSubmit={onSubmit}
        onCancel={() => {}}
      />,
    );

    expect(screen.getByLabelText('Start time')).toHaveValue('09:00');
    expect(screen.getByLabelText('End time')).toHaveValue('09:30');

    fireEvent.click(screen.getByRole('button', { name: 'Save event' }));

    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(onSubmit.mock.calls[0]![0]).toMatchObject({
      title: 'Weekly standup',
      localStart: '2026-09-07T09:00:00',
      localEnd: '2026-09-07T09:30:00',
    });
  });

  describe('editing a series', () => {
    const series = {
      title: 'Weekly standup',
      localStart: '2026-09-07T09:00:00',
      localEnd: '2026-09-07T09:30:00',
      date: '2026-09-07',
      timezoneId: 'America/New_York',
      isVariableSchedule: false,
    };

    function edit(initial: object, change: () => void) {
      const onSubmit = vi.fn().mockResolvedValue(undefined);
      render(
        <EventForm
          timezoneId="Europe/London"
          initial={{ ...series, ...initial }}
          onSubmit={onSubmit}
          onCancel={() => {}}
        />,
      );
      change();
      fireEvent.click(screen.getByRole('button', { name: 'Save event' }));
      expect(onSubmit).toHaveBeenCalledTimes(1);
      return onSubmit.mock.calls[0]![0];
    }
    const rename = () =>
      fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Team standup' } });
    const choose = (value: string) =>
      fireEvent.change(screen.getByLabelText('Repeats'), { target: { value } });

    it.each([
      'FREQ=WEEKLY',
      'FREQ=WEEKLY;INTERVAL=2;COUNT=8',
      'FREQ=DAILY;UNTIL=20261231',
      // Not expressible in the form, so it must survive as it is.
      'FREQ=WEEKLY;BYDAY=MO,WE',
      'FREQ=MONTHLY;BYDAY=-1FR',
    ])('keeps %s and the zone when only the title changes', (recurrenceRule) => {
      expect(edit({ recurrenceRule }, rename)).toMatchObject({
        title: 'Team standup',
        recurrenceRule,
        timezoneId: 'America/New_York',
        isVariableSchedule: false,
      });
    });

    it('keeps a variable schedule', () => {
      expect(edit({ recurrenceRule: null, isVariableSchedule: true }, rename)).toMatchObject({
        recurrenceRule: null,
        isVariableSchedule: true,
      });
    });

    it('still lets the user change or remove the rule', () => {
      expect(edit({ recurrenceRule: 'FREQ=WEEKLY' }, () => choose('none'))).toMatchObject({
        recurrenceRule: null,
      });
      cleanup();
      expect(
        edit({ recurrenceRule: 'FREQ=WEEKLY;BYDAY=MO,WE' }, () => choose('daily')),
      ).toMatchObject({ recurrenceRule: 'FREQ=DAILY' });
    });
  });

  it('refuses to submit without a title', () => {
    const onSubmit = vi.fn();
    render(<EventForm timezoneId="America/New_York" onSubmit={onSubmit} onCancel={() => {}} />);

    fireEvent.click(screen.getByRole('button', { name: 'Save event' }));
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('does not offer either sharing option on a new event', () => {
    // No user can connect to a friend yet and event access is owner-only, so
    // either choice would save an event that is shared with nobody.
    render(<EventForm timezoneId="America/New_York" onSubmit={() => {}} onCancel={() => {}} />);

    expect(screen.getByRole('option', { name: /^All friends/ })).toBeDisabled();
    expect(screen.getByRole('option', { name: /^Select friends/ })).toBeDisabled();
    expect(screen.getByRole('option', { name: 'Private' })).toBeEnabled();
    expect(screen.getByRole('option', { name: /^Busy/ })).toBeEnabled();
  });

  it('keeps the sharing choice of an event that already has one', () => {
    // Seeded and API-created events can carry `shared_all`. Editing one must
    // not leave its value on an option the user could never pick again.
    render(
      <EventForm
        timezoneId="America/New_York"
        initial={{ visibility: 'shared_all' }}
        onSubmit={() => {}}
        onCancel={() => {}}
      />,
    );

    expect(screen.getByLabelText('Visibility')).toHaveValue('shared_all');
    expect(screen.getByRole('option', { name: /^All friends/ })).toBeEnabled();
    expect(screen.getByRole('option', { name: /^Select friends/ })).toBeDisabled();
  });
});
