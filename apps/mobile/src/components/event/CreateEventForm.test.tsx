import { fireEvent, render } from '@testing-library/react-native';
import { CreateEventForm } from './CreateEventForm';

// `@planpal/recurrence` is authored for NodeNext: its sources import
// `./rrule.js` / `./types.js` for files that are `.ts`. Metro rewrites those
// (see metro.config.js) but jest cannot resolve them, so route the package to
// the real rrule.ts and point its `./types.js` at types.ts. buildRRule itself
// stays the real implementation, so the 'FREQ=WEEKLY' assertion is not a mock.
jest.mock(
  '../../../../../packages/recurrence/src/types.js',
  () => jest.requireActual('../../../../../packages/recurrence/src/types.ts'),
  { virtual: true },
);
jest.mock('@planpal/recurrence', () =>
  jest.requireActual('../../../../../packages/recurrence/src/rrule.ts'),
);

const TZ ='Europe/London';
const DATE = '2026-07-15';

type Target = Parameters<typeof fireEvent.press>[0];

/**
 * Renders the form with a fixed date and timezone. `render` and
 * `fireEvent.*` must be awaited in this RNTL version (see
 * `FeedbackForm.test.tsx`), otherwise queries read the pre-change tree.
 */
async function renderForm() {
  const onSubmit = jest.fn();
  const utils = await render(
    <CreateEventForm initialDate={DATE} timezoneId={TZ} onSubmit={onSubmit} onCancel={jest.fn()} />,
  );
  return { onSubmit, ...utils };
}

describe('CreateEventForm', () => {
  it('does nothing on Add while the title is blank', async () => {
    const { onSubmit, getByText } = await renderForm();

    await fireEvent.press(getByText('Add'));

    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('does nothing on Add when the title is only whitespace', async () => {
    const { onSubmit, getByText, getByPlaceholderText } = await renderForm();

    await fireEvent.changeText(getByPlaceholderText('Event title'), '   ');
    await fireEvent.press(getByText('Add'));

    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('submits the trimmed title, local times, timezone and defaults for a one-off event', async () => {
    const { onSubmit, getByText, getByPlaceholderText } = await renderForm();

    await fireEvent.changeText(getByPlaceholderText('Event title'), '  Team lunch  ');
    await fireEvent.press(getByText('Add'));

    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(onSubmit).toHaveBeenCalledWith({
      title: 'Team lunch',
      description: '',
      localStart: '2026-07-15T09:00:00',
      localEnd: '2026-07-15T10:00:00',
      timezoneId: TZ,
      recurrenceRule: null,
      isVariableSchedule: false,
      visibility: 'private',
      notificationLeadTimes: [10],
    });
  });

  it('builds localStart and localEnd from the edited date and times', async () => {
    const { onSubmit, getByText, getByPlaceholderText, getAllByPlaceholderText } =
      await renderForm();

    await fireEvent.changeText(getByPlaceholderText('Event title'), 'Dentist');
    await fireEvent.changeText(getByPlaceholderText('YYYY-MM-DD'), '2026-08-03');
    const [start, end] = getAllByPlaceholderText('HH:MM') as [Target, Target];
    await fireEvent.changeText(start, '13:30');
    await fireEvent.changeText(end, '14:15');
    await fireEvent.press(getByText('Add'));

    expect(onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({
        localStart: '2026-08-03T13:30:00',
        localEnd: '2026-08-03T14:15:00',
      }),
    );
  });

  it('submits FREQ=WEEKLY when Weekly is chosen', async () => {
    const { onSubmit, getByText, getByPlaceholderText } = await renderForm();

    await fireEvent.changeText(getByPlaceholderText('Event title'), 'Standup');
    await fireEvent.press(getByText('Does not repeat'));
    await fireEvent.press(getByText('Weekly'));
    await fireEvent.press(getByText('Add'));

    expect(onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({ recurrenceRule: 'FREQ=WEEKLY', isVariableSchedule: false }),
    );
  });

  it.each(['All friends (needs friend connections — M6)', 'Select friends (needs the friend list — M6)'])(
    'does not let "%s" be chosen',
    async (label) => {
      const { onSubmit, getByText, getByPlaceholderText } = await renderForm();

      await fireEvent.changeText(getByPlaceholderText('Event title'), 'Secret');
      await fireEvent.press(getByText('Private'));
      await fireEvent.press(getByText(label));

      // The picker stays open on the disabled option and the value is unchanged.
      expect(getByText(label)).toBeTruthy();
      await fireEvent.press(getByText('Add'));

      expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ visibility: 'private' }));
    },
  );

  it('still lets the built visibility "Busy (time only)" be chosen', async () => {
    const { onSubmit, getByText, getByPlaceholderText } = await renderForm();

    await fireEvent.changeText(getByPlaceholderText('Event title'), 'Appointment');
    await fireEvent.press(getByText('Private'));
    await fireEvent.press(getByText('Busy (time only)'));
    await fireEvent.press(getByText('Add'));

    expect(onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({ visibility: 'sensitive_public' }),
    );
  });
});
