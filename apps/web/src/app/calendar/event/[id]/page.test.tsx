import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

const get = vi.fn();
const update = vi.fn();
const push = vi.fn();
vi.mock('next/navigation', () => ({
  useParams: () => ({ id: 'e1' }),
  useRouter: () => ({ push }),
}));
vi.mock('../../../../lib/planpalClient', () => ({
  getPlanPalClient: () => ({ events: { get, update } }),
}));

import EditEventPage from './page';

afterEach(cleanup);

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
