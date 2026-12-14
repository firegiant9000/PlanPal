import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DayTimeSheet } from './DayTimeSheet';
import type { WebOccurrence } from './types';

afterEach(cleanup);

function occurrence(overrides: Partial<WebOccurrence> = {}): WebOccurrence {
  return {
    eventId: 'e1',
    occurrenceDate: '2026-09-07',
    title: 'Weekly standup',
    localStart: '2026-09-07T09:00:00',
    localEnd: '2026-09-07T09:30:00',
    timezoneId: 'America/New_York',
    visibility: 'private',
    colorLabel: null,
    isException: false,
    isVariableSchedule: false,
    ...overrides,
  };
}

function placeholder(overrides: Partial<WebOccurrence> = {}): WebOccurrence {
  return occurrence({
    eventId: 'v1',
    title: 'Shift work',
    isVariableSchedule: true,
    ...overrides,
  });
}

describe('DayTimeSheet', () => {
  it('lists a variable-schedule placeholder as not yet entered, not as a bar', () => {
    render(<DayTimeSheet date="2026-09-07" occurrences={[occurrence(), placeholder()]} />);

    const item = screen.getByRole('listitem');
    expect(item).toHaveTextContent('Shift work — schedule not yet entered');

    // Only the timed occurrence is a bar; the placeholder has no concrete time.
    const bars = screen.getAllByRole('button');
    expect(bars).toHaveLength(1);
    expect(bars[0]).toHaveAccessibleName(/^Weekly standup at /);
    expect(screen.queryByRole('button', { name: /Shift work/ })).not.toBeInTheDocument();
  });

  it('calls onSelect with the occurrence when its bar is clicked', () => {
    const onSelect = vi.fn();
    const timed = occurrence();
    render(
      <DayTimeSheet date="2026-09-07" occurrences={[timed, placeholder()]} onSelect={onSelect} />,
    );

    fireEvent.click(screen.getByRole('button', { name: /^Weekly standup at / }));

    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(onSelect).toHaveBeenCalledWith(timed);
  });

  it('renders no list when there are no placeholders', () => {
    render(<DayTimeSheet date="2026-09-07" occurrences={[occurrence()]} />);

    expect(screen.queryByRole('list')).not.toBeInTheDocument();
    expect(screen.queryByText(/schedule not yet entered/)).not.toBeInTheDocument();
  });

  it('labels the section with the date', () => {
    render(<DayTimeSheet date="2026-09-07" occurrences={[]} />);

    expect(screen.getByRole('region', { name: 'Day view for 2026-09-07' })).toBeInTheDocument();
  });
});
