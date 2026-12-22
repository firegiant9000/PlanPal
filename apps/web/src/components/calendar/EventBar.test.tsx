import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { EventBar } from './EventBar';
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

function renderBar(
  o: WebOccurrence,
  props: { column?: number; columnCount?: number; onSelect?: (o: WebOccurrence) => void } = {},
) {
  return render(
    <EventBar
      occurrence={o}
      topFraction={0.25}
      heightFraction={0.1}
      column={props.column ?? 0}
      columnCount={props.columnCount ?? 1}
      onSelect={props.onSelect}
    />,
  );
}

describe('EventBar', () => {
  it('shows Busy and never the title for a sensitive_public occurrence', () => {
    const { container } = renderBar(
      occurrence({ visibility: 'sensitive_public', title: 'Oncology consult' }),
    );
    const button = screen.getByRole('button');
    expect(button).toHaveTextContent('Busy');
    expect(button).toHaveAttribute('aria-label', 'Busy at 9:00 AM');
    expect(container.innerHTML).not.toContain('Oncology consult');
  });

  it('shows the title for a private occurrence', () => {
    renderBar(occurrence({ visibility: 'private', title: 'Weekly standup' }));
    const button = screen.getByRole('button');
    expect(button).toHaveTextContent('Weekly standup');
    expect(button).not.toHaveTextContent('Busy');
    expect(button).toHaveAttribute('aria-label', 'Weekly standup at 9:00 AM');
  });

  it('reports its occurrence to onSelect on click', () => {
    const onSelect = vi.fn();
    const o = occurrence();
    renderBar(o, { onSelect });
    fireEvent.click(screen.getByRole('button'));
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(onSelect).toHaveBeenCalledWith(o);
  });

  it('does not throw on click without onSelect', () => {
    renderBar(occurrence());
    expect(() => fireEvent.click(screen.getByRole('button'))).not.toThrow();
  });

  it('positions by zero-based column: column 1 of 3 is left 33.33% and width 33.33%', () => {
    renderBar(occurrence(), { column: 1, columnCount: 3 });
    const button = screen.getByRole('button');
    expect(parseFloat(button.style.left)).toBeCloseTo(33.33, 1);
    expect(parseFloat(button.style.width)).toBeCloseTo(33.33, 1);
  });

  it('fills the row for a single column', () => {
    renderBar(occurrence(), { column: 0, columnCount: 1 });
    const button = screen.getByRole('button');
    expect(button.style.left).toBe('0%');
    expect(button.style.width).toBe('100%');
  });
});
