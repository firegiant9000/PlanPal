import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { WebOccurrence } from './types';
import { WeekStrip } from './WeekStrip';

afterEach(cleanup);

// Fixed dates: 2026-12-09 is a Wednesday, so its week runs Sun 12-06 .. Sat 12-12.
const ANCHOR = '2026-12-09';
const WEEK = [
  '2026-12-06',
  '2026-12-07',
  '2026-12-08',
  '2026-12-09',
  '2026-12-10',
  '2026-12-11',
  '2026-12-12',
];

function occurrence(overrides: Partial<WebOccurrence> = {}): WebOccurrence {
  return {
    eventId: 'e1',
    occurrenceDate: '2026-12-08',
    title: 'Weekly standup',
    localStart: '2026-12-08T09:00:00',
    localEnd: '2026-12-08T09:30:00',
    timezoneId: 'America/New_York',
    visibility: 'private',
    colorLabel: null,
    isException: false,
    isVariableSchedule: false,
    ...overrides,
  };
}

function renderStrip(
  props: Partial<Parameters<typeof WeekStrip>[0]> = {},
  onSelectDate: (date: string) => void = () => {},
) {
  return render(
    <WeekStrip
      anchorDate={ANCHOR}
      occurrencesByDate={{}}
      selectedDate={ANCHOR}
      onSelectDate={onSelectDate}
      {...props}
    />,
  );
}

describe('WeekStrip', () => {
  it('renders seven tabs for the Sunday-first week around the anchor', () => {
    renderStrip();

    const tabs = screen.getAllByRole('tab');
    expect(tabs.map((t) => t.getAttribute('data-testid'))).toEqual(WEEK.map((d) => `week-${d}`));
  });

  it('marks only the tab equal to selectedDate as selected', () => {
    renderStrip({ selectedDate: '2026-12-11' });

    for (const date of WEEK) {
      const expected = date === '2026-12-11' ? 'true' : 'false';
      expect(screen.getByTestId(`week-${date}`)).toHaveAttribute('aria-selected', expected);
    }
  });

  it('selects nothing when selectedDate is outside the shown week', () => {
    renderStrip({ selectedDate: '2026-12-20' });

    for (const tab of screen.getAllByRole('tab')) {
      expect(tab).toHaveAttribute('aria-selected', 'false');
    }
  });

  it('shows a dot only on days that have occurrences', () => {
    renderStrip({
      occurrencesByDate: {
        '2026-12-08': [occurrence()],
        // An empty list is the same as no entry: no dot.
        '2026-12-10': [],
      },
    });

    expect(within(screen.getByTestId('week-2026-12-08')).getByText('•')).toBeInTheDocument();
    for (const date of WEEK.filter((d) => d !== '2026-12-08')) {
      expect(within(screen.getByTestId(`week-${date}`)).queryByText('•')).not.toBeInTheDocument();
    }
  });

  it('calls onSelectDate with the clicked tab date', () => {
    const onSelectDate = vi.fn();
    renderStrip({}, onSelectDate);

    fireEvent.click(screen.getByTestId('week-2026-12-11'));

    expect(onSelectDate).toHaveBeenCalledTimes(1);
    expect(onSelectDate).toHaveBeenCalledWith('2026-12-11');
  });
});
