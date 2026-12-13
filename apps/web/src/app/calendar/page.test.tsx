import '@testing-library/jest-dom/vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PlanPalApiError } from '@planpal/api-client';
import CalendarPage from './page';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));

const range = vi.fn();
vi.mock('../../lib/planpalClient', () => ({
  getPlanPalClient: () => ({ occurrences: { range } }),
}));

const EMPTY = 'Nothing scheduled this month.';
const FAILED = "Couldn't load your calendar. Your events are safe.";
const OFFLINE = 'You are offline. Showing nothing rather than something stale.';
const FORBIDDEN = 'Your session expired. Sign in again.';

/** An occurrence on `date`, which the test takes from the fetched window so it is always drawn. */
function occurrence(title: string, date: string) {
  return {
    eventId: `event-${title}`,
    occurrenceDate: date,
    title,
    localStart: '09:00',
    localEnd: '10:00',
    timezoneId: 'America/New_York',
    visibility: 'full',
    colorLabel: null,
    isException: false,
    isVariableSchedule: false,
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

afterEach(cleanup);

describe('calendar page load states', () => {
  beforeEach(() => {
    range.mockReset();
  });

  it('shows the empty message without a retry button when nothing is scheduled', async () => {
    range.mockResolvedValue([]);
    render(<CalendarPage />);

    expect(await screen.findByText(EMPTY)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument();
  });

  it.each([401, 403])('treats HTTP %i as an expired session', async (status) => {
    range.mockRejectedValue(new PlanPalApiError('UNAUTHENTICATED', 'nope', status));
    render(<CalendarPage />);

    expect(await screen.findByText(FORBIDDEN)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });

  it('treats any other API status as a failed load, not an expired session', async () => {
    range.mockRejectedValue(new PlanPalApiError('INTERNAL_ERROR', 'boom', 500));
    render(<CalendarPage />);

    expect(await screen.findByText(FAILED)).toBeInTheDocument();
    expect(screen.queryByText(FORBIDDEN)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });

  it('treats a non-API error as offline', async () => {
    range.mockRejectedValue(new Error('Failed to fetch'));
    render(<CalendarPage />);

    expect(await screen.findByText(OFFLINE)).toBeInTheDocument();
    expect(screen.queryByText(FAILED)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });

  it('"Try again" asks for the same range again and shows the new result', async () => {
    range.mockRejectedValueOnce(new Error('Failed to fetch'));
    range.mockResolvedValueOnce([]);
    render(<CalendarPage />);

    fireEvent.click(await screen.findByRole('button', { name: 'Try again' }));

    expect(await screen.findByText(EMPTY)).toBeInTheDocument();
    expect(range).toHaveBeenCalledTimes(2);
    expect(range.mock.calls[1]).toEqual(range.mock.calls[0]);
  });
});

describe('calendar page month changes', () => {
  beforeEach(() => {
    range.mockReset();
  });

  it("ignores an earlier month's late answer after moving to the next month", async () => {
    const first = deferred<ReturnType<typeof occurrence>[]>();
    range.mockReturnValueOnce(first.promise);
    range.mockImplementationOnce(async (from: string) => [occurrence('New month item', from)]);
    render(<CalendarPage />);
    await waitFor(() => expect(range).toHaveBeenCalledTimes(1));

    fireEvent.click(screen.getByRole('button', { name: 'Next month' }));
    expect((await screen.findAllByText('New month item')).length).toBeGreaterThan(0);
    expect(range).toHaveBeenCalledTimes(2);

    // The month the user already left answers last.
    const [earlierFrom] = range.mock.calls[0] as [string];
    await act(async () => {
      first.resolve([occurrence('Old month item', earlierFrom)]);
    });
    await waitFor(() => expect(screen.getAllByText('New month item').length).toBeGreaterThan(0));

    expect(screen.queryAllByText('Old month item')).toHaveLength(0);
    expect(screen.queryByText(EMPTY)).not.toBeInTheDocument();
  });

  it("ignores an earlier month's late failure after moving to the next month", async () => {
    let rejectFirst!: (reason: unknown) => void;
    range.mockReturnValueOnce(
      new Promise((_, reject) => {
        rejectFirst = reject;
      }),
    );
    range.mockImplementationOnce(async (from: string) => [occurrence('New month item', from)]);
    render(<CalendarPage />);
    await waitFor(() => expect(range).toHaveBeenCalledTimes(1));

    fireEvent.click(screen.getByRole('button', { name: 'Next month' }));
    expect((await screen.findAllByText('New month item')).length).toBeGreaterThan(0);

    await act(async () => {
      rejectFirst(new Error('Failed to fetch'));
    });

    expect(screen.queryByText(OFFLINE)).not.toBeInTheDocument();
    expect(screen.getAllByText('New month item').length).toBeGreaterThan(0);
  });
});
