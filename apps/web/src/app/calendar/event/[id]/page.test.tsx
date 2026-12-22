import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

const get = vi.fn();
const update = vi.fn();
const remove = vi.fn();
const push = vi.fn();
vi.mock('next/navigation', () => ({
  useParams: () => ({ id: 'e1' }),
  useRouter: () => ({ push }),
}));
vi.mock('../../../../lib/planpalClient', () => ({
  getPlanPalClient: () => ({ events: { get, update, remove } }),
}));

import EditEventPage from './page';

afterEach(() => {
  cleanup();
  get.mockReset();
  update.mockReset();
  remove.mockReset();
  push.mockReset();
});

const storedEvent = {
  title: 'Weekly standup',
  description: null,
  visibility: 'private',
  localStart: '2026-09-07T09:00:00',
  localEnd: '2026-09-07T09:30:00',
  timezoneId: 'Asia/Tokyo',
  recurrenceRule: null,
  isVariableSchedule: false,
};

it('deletes the event and returns to the calendar', async () => {
  get.mockResolvedValue(storedEvent);
  remove.mockResolvedValue(undefined);
  render(<EditEventPage />);

  fireEvent.click(await screen.findByRole('button', { name: 'Delete this event' }));

  await waitFor(() => expect(push).toHaveBeenCalledWith('/calendar'));
  expect(remove).toHaveBeenCalledWith('e1');
});

it('shows the error and stays put when delete fails', async () => {
  get.mockResolvedValue(storedEvent);
  remove.mockRejectedValue(new Error('Delete refused'));
  render(<EditEventPage />);

  fireEvent.click(await screen.findByRole('button', { name: 'Delete this event' }));

  expect(await screen.findByText('Delete refused')).toBeInTheDocument();
  expect(push).not.toHaveBeenCalled();
});

it('shows the load error with a way back to the calendar', async () => {
  get.mockRejectedValue(new Error('Event not found'));
  render(<EditEventPage />);

  expect(await screen.findByText('Event not found')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Back to calendar' }));
  expect(push).toHaveBeenCalledWith('/calendar');
});

it('keeps the form and the typed value, with an inline error, when save fails', async () => {
  get.mockResolvedValue(storedEvent);
  update.mockRejectedValue(new Error('Save refused'));
  render(<EditEventPage />);

  fireEvent.change(await screen.findByLabelText('Title'), { target: { value: 'Edited title' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save event' }));

  expect(await screen.findByText('Save refused')).toBeInTheDocument();
  expect(screen.getByLabelText('Title')).toHaveValue('Edited title');
  expect(screen.getByRole('button', { name: 'Save event' })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Back to calendar' })).not.toBeInTheDocument();
  expect(push).not.toHaveBeenCalled();
});

it('saves a renamed series with its stored rule and zone', async () => {
  get.mockResolvedValue({
    title: 'Weekly standup',
    description: null,
    visibility: 'private',
    localStart: '2026-09-07T09:00:00',
    localEnd: '2026-09-07T09:30:00',
    timezoneId: 'Asia/Tokyo',
    recurrenceRule: 'FREQ=WEEKLY;BYDAY=MO,WE',
    isVariableSchedule: false,
  });
  update.mockResolvedValue({});
  render(<EditEventPage />);

  fireEvent.change(await screen.findByLabelText('Title'), { target: { value: 'Team standup' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save event' }));

  await waitFor(() => expect(push).toHaveBeenCalledWith('/calendar'));
  expect(update).toHaveBeenCalledWith(
    'e1',
    expect.objectContaining({
      title: 'Team standup',
      timezoneId: 'Asia/Tokyo',
      recurrenceRule: 'FREQ=WEEKLY;BYDAY=MO,WE',
      isVariableSchedule: false,
    }),
  );
});
