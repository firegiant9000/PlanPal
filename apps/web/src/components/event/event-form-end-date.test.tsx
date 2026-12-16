import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { EventForm } from './EventForm';

afterEach(cleanup);

function setup(initial?: React.ComponentProps<typeof EventForm>['initial']) {
  const onSubmit = vi.fn().mockResolvedValue(undefined);
  render(
    <EventForm
      timezoneId="America/New_York"
      initial={initial}
      onSubmit={onSubmit}
      onCancel={() => {}}
    />,
  );
  return onSubmit;
}

function fill(date: string, start: string, end: string) {
  fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Night shift' } });
  fireEvent.change(screen.getByLabelText('Date'), { target: { value: date } });
  fireEvent.change(screen.getByLabelText('Start time'), { target: { value: start } });
  fireEvent.change(screen.getByLabelText('End time'), { target: { value: end } });
}

const save = () => fireEvent.click(screen.getByRole('button', { name: 'Save event' }));

describe('EventForm end date', () => {
  it('submits 23:00 to 01:00 the next day with both dates', () => {
    const onSubmit = setup();
    fill('2026-09-07', '23:00', '01:00');
    fireEvent.change(screen.getByLabelText('End date'), { target: { value: '2026-09-08' } });
    save();

    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(onSubmit.mock.calls[0]![0]).toMatchObject({
      localStart: '2026-09-07T23:00:00',
      localEnd: '2026-09-08T01:00:00',
      timezoneId: 'America/New_York',
    });
  });

  it('keeps the start and end of an overnight event when saved unchanged', () => {
    const onSubmit = setup({
      title: 'Night shift',
      localStart: '2026-09-07T23:00:00',
      localEnd: '2026-09-08T01:00:00',
      date: '2026-09-07',
    });
    expect(screen.getByLabelText('End date')).toHaveValue('2026-09-08');
    save();

    expect(onSubmit.mock.calls[0]![0]).toMatchObject({
      localStart: '2026-09-07T23:00:00',
      localEnd: '2026-09-08T01:00:00',
    });
  });

  it('moves the end date by the same number of days as the start date', () => {
    const onSubmit = setup({
      title: 'Night shift',
      localStart: '2026-09-07T23:00:00',
      localEnd: '2026-09-08T01:00:00',
      date: '2026-09-07',
    });
    fireEvent.change(screen.getByLabelText('Date'), { target: { value: '2026-09-10' } });
    expect(screen.getByLabelText('End date')).toHaveValue('2026-09-11');
    save();

    expect(onSubmit.mock.calls[0]![0]).toMatchObject({
      localStart: '2026-09-10T23:00:00',
      localEnd: '2026-09-11T01:00:00',
    });
  });

  it('makes the end date follow the start date until the user sets it', () => {
    setup();
    fireEvent.change(screen.getByLabelText('Date'), { target: { value: '2026-09-07' } });
    expect(screen.getByLabelText('End date')).toHaveValue('2026-09-07');
    fireEvent.change(screen.getByLabelText('Date'), { target: { value: '2026-09-09' } });
    expect(screen.getByLabelText('End date')).toHaveValue('2026-09-09');
  });

  it('does not throw on an unparsable start date and leaves the end alone', () => {
    setup({ title: 'x', localStart: '2026-09-07T09:00:00', localEnd: '2026-09-08T10:00:00' });
    fireEvent.change(screen.getByLabelText('Date'), { target: { value: '202609-09-07' } });
    expect(screen.getByLabelText('End date')).toHaveValue('2026-09-08');
  });

  it('keeps the offset when the start date is cleared and then set again', () => {
    setup({ title: 'x', localStart: '2026-09-07T09:00:00', localEnd: '2026-09-08T10:00:00' });
    fireEvent.change(screen.getByLabelText('Date'), { target: { value: '' } });
    fireEvent.change(screen.getByLabelText('Date'), { target: { value: '2026-09-10' } });
    expect(screen.getByLabelText('End date')).toHaveValue('2026-09-11');
  });

  it('stops following the start once the user sets the end date', () => {
    const onSubmit = setup();
    fill('2026-09-07', '09:00', '10:00');
    fireEvent.change(screen.getByLabelText('End date'), { target: { value: '2026-09-09' } });
    fireEvent.change(screen.getByLabelText('Date'), { target: { value: '2026-09-10' } });
    expect(screen.getByLabelText('End date')).toHaveValue('2026-09-09');
    save();
    expect(onSubmit).not.toHaveBeenCalled();
    expect(screen.getByText('The end must be after the start.')).toBeInTheDocument();
  });

  it('rolls over a month and year boundary', () => {
    const onSubmit = setup();
    fill('2026-12-30', '23:00', '01:00');
    fireEvent.change(screen.getByLabelText('Date'), { target: { value: '2026-12-31' } });
    fireEvent.change(screen.getByLabelText('End date'), { target: { value: '2027-01-01' } });
    save();
    expect(onSubmit.mock.calls[0]![0]).toMatchObject({
      localStart: '2026-12-31T23:00:00',
      localEnd: '2027-01-01T01:00:00',
    });
  });

  it('shifts across a year boundary when the start moves', () => {
    setup({ title: 'x', localStart: '2026-12-30T23:00:00', localEnd: '2026-12-31T01:00:00' });
    fireEvent.change(screen.getByLabelText('Date'), { target: { value: '2026-12-31' } });
    expect(screen.getByLabelText('End date')).toHaveValue('2027-01-01');
  });

  it('refuses an end before the start with a message', () => {
    const onSubmit = setup();
    fill('2026-09-07', '23:00', '01:00');
    save();

    expect(onSubmit).not.toHaveBeenCalled();
    expect(screen.getByText('The end must be after the start.')).toBeInTheDocument();
  });

  it('refuses an end date before the start date', () => {
    const onSubmit = setup();
    fill('2026-09-07', '09:00', '10:00');
    fireEvent.change(screen.getByLabelText('End date'), { target: { value: '2026-09-06' } });
    save();

    expect(onSubmit).not.toHaveBeenCalled();
    expect(screen.getByText('The end must be after the start.')).toBeInTheDocument();
  });

  it('submits a same-day event exactly as before', () => {
    const onSubmit = setup();
    fill('2026-09-07', '09:00', '09:30');
    save();

    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(onSubmit.mock.calls[0]![0]).toEqual({
      title: 'Night shift',
      description: null,
      localStart: '2026-09-07T09:00:00',
      localEnd: '2026-09-07T09:30:00',
      timezoneId: 'America/New_York',
      recurrenceRule: null,
      isVariableSchedule: false,
      visibility: 'private',
    });
  });
});
