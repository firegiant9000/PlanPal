/**
 * /events — master event CRUD (M2).
 *
 * Routes:
 *   GET    /events                             list master events (paginated)
 *   POST   /events                             create a master/standalone event
 *   GET    /events/:id                         get one event
 *   PATCH  /events/:id                         update master (ALL scope)
 *   DELETE /events/:id                         delete master + all exceptions
 *   PATCH  /events/:id/occurrences/:date       THIS-override an occurrence
 *   DELETE /events/:id/occurrences/:date       THIS-cancel an occurrence
 *
 * The override route is PATCH returning EventOccurrenceResult, per the
 * contract. It previously answered PUT and returned the raw exception row in
 * the Event shape — which cannot represent a sparse exception without emitting
 * null for six required non-nullable fields.
 */
import { getUserClient, type DbClient } from '../_shared/auth.ts';
import type { Database, Json } from '../_shared/database.types.ts';
import { readJsonObject } from '../_shared/body.ts';
import {
  badRequest,
  dbError,
  handleOptions,
  methodNotAllowed,
  notFound,
  ok,
  unauthenticated,
} from '../_shared/response.ts';
import {
  expandOccurrences,
  mapEventRow,
  parseRRule,
  UnsupportedRRuleError,
  type EventRow,
} from '../_shared/recurrence/index.ts';
import { toEventModel, toEventModels } from '../_shared/serialize.ts';
import {
  isCalendarDate,
  LOCAL_DT_RE,
  validateTimezone,
  VISIBILITIES,
} from '../_shared/validate.ts';
import {
  isVariableWeek,
  variablePlaceholder,
} from '../_shared/variable.ts';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return handleOptions();

  const auth = await getUserClient(req);
  if (!auth) return unauthenticated();
  const { client, userId } = auth;

  const url = new URL(req.url);
  // Path: /events, /events/:id, /events/:id/occurrences/:date
  const segments = url.pathname.replace(/^\/+/, '').split('/');
  // segments[0] = "events", [1] = eventId?, [2] = "occurrences"?, [3] = date?
  const eventId = segments[1] ?? null;
  const isOccurrencePath = segments[2] === 'occurrences';
  const occurrenceDate = isOccurrencePath ? (segments[3] ?? null) : null;

  // --- Collection ---
  if (!eventId) {
    if (req.method === 'GET') return listEvents(client, userId, url);
    if (req.method === 'POST') return createEvent(client, userId, req);
    return methodNotAllowed();
  }

  if (!UUID_RE.test(eventId)) return notFound('Event');

  // --- Occurrence sub-resource ---
  // Never fall through: `/events/:id/occurrences` with a missing or malformed
  // date previously dropped into the single-event branch, where a DELETE that
  // meant "cancel one day" deleted the entire master and its exceptions.
  if (isOccurrencePath) {
    if (!occurrenceDate || !isCalendarDate(occurrenceDate)) {
      return badRequest('Occurrence date must be a real calendar date (YYYY-MM-DD).');
    }
    if (req.method === 'PATCH')
      return overrideOccurrence(client, userId, eventId, occurrenceDate, req);
    if (req.method === 'DELETE') return cancelOccurrence(client, userId, eventId, occurrenceDate);
    return methodNotAllowed();
  }

  // --- Single event ---
  if (req.method === 'GET') return getEvent(client, userId, eventId);
  if (req.method === 'PATCH') return updateEvent(client, userId, eventId, req);
  if (req.method === 'DELETE') return deleteEvent(client, userId, eventId);
  return methodNotAllowed();
});

// ---------------------------------------------------------------------------
// Handlers
// ---------------------------------------------------------------------------

async function listEvents(client: DbClient, userId: string, url: URL) {
  const rawLimit = Number(url.searchParams.get('limit') ?? '50');
  if (!Number.isInteger(rawLimit) || rawLimit < 1) {
    return badRequest('"limit" must be a positive integer.');
  }
  const limit = Math.min(rawLimit, 100);
  const cursor = url.searchParams.get('cursor');

  let query = client
    .from('events')
    .select('*')
    .eq('owner_id', userId)
    .eq('is_master', true)
    // Keyset pagination requires the sort key and the cursor to be the same
    // column, and that column to be unique. `id` is the primary key; ordering
    // by created_at while seeking on id (the previous behaviour) silently
    // skipped and repeated rows.
    .order('id', { ascending: true })
    .limit(limit + 1);

  if (cursor) {
    if (!UUID_RE.test(cursor)) return badRequest('"cursor" must be a valid event id.');
    query = query.gt('id', cursor);
  }

  const { data, error } = await query;
  if (error) return dbError(error, 'events:list');

  const items = data ?? [];
  const hasMore = items.length > limit;
  const page = hasMore ? items.slice(0, limit) : items;
  const nextCursor = hasMore ? (page[page.length - 1]?.id ?? null) : null;

  return ok({ items: toEventModels(page), nextCursor });
}

async function createEvent(client: DbClient, userId: string, req: Request) {
  const body = await readJsonObject(req);
  if (body instanceof Response) return body;

  const validation = validateEventWrite(body);
  if (validation) return badRequest(validation);

  const row = {
    owner_id: userId,
    title: body.title as string,
    description: (body.description as string | null) ?? null,
    location: (body.location as string | null) ?? null,
    local_start: body.localStart as string,
    local_end: body.localEnd as string,
    timezone_id: body.timezoneId as string,
    is_master: true,
    recurrence_rule: (body.recurrenceRule as string | null) ?? null,
    is_variable_schedule: (body.isVariableSchedule as boolean | null) ?? false,
    // Narrowed to the column's enum, which `validateEventWrite` above has
    // already proved: it rejects anything outside VISIBILITIES. Before the
    // schema was generated this field was typed `string` and the mismatch was
    // invisible — an unvalidated write would have reached the database and
    // failed there instead of here.
    visibility: body.visibility as Database['public']['Enums']['visibility'],
    color_label: (body.colorLabel as string | null) ?? null,
    shared_with: (body.sharedWith as string[] | null) ?? [],
  };

  const { data, error } = await client.from('events').insert(row).select().single();
  if (error) return dbError(error, 'events:create');
  return ok(toEventModel(data), 201);
}

async function getEvent(client: DbClient, userId: string, eventId: string) {
  const { data, error } = await client
    .from('events')
    .select('*')
    .eq('id', eventId)
    .eq('owner_id', userId)
    .maybeSingle();
  if (error) return dbError(error, 'events:get');
  if (!data) return notFound('Event');
  return ok(toEventModel(data));
}

async function updateEvent(client: DbClient, userId: string, eventId: string, req: Request) {
  const body = await readJsonObject(req);
  if (body instanceof Response) return body;

  const allowed: Record<string, string> = {
    title: 'title',
    description: 'description',
    location: 'location',
    localStart: 'local_start',
    localEnd: 'local_end',
    timezoneId: 'timezone_id',
    recurrenceRule: 'recurrence_rule',
    isVariableSchedule: 'is_variable_schedule',
    visibility: 'visibility',
    colorLabel: 'color_label',
    sharedWith: 'shared_with',
  };

  const patch: Record<string, unknown> = {};
  for (const [clientKey, dbKey] of Object.entries(allowed)) {
    if (Object.hasOwn(body, clientKey)) patch[dbKey] = body[clientKey];
  }

  if (Object.keys(patch).length === 0) return badRequest('No updatable fields provided.');

  const validation = validateEventPatch(body);
  if (validation) return badRequest(validation);

  if (['local_start', 'recurrence_rule', 'is_variable_schedule'].some((key) => key in patch)) {
    const refused = await refuseInvertedOverride(client, userId, eventId, patch);
    if (refused) return refused;
  }

  const { data, error } = await client
    .from('events')
    // Asserted once, here, and only because the patch is assembled key by key
    // from the `allowed` map above — the keys are ours, and the values have
    // just been validated. This is a narrowing of a hand-built object, not the
    // old `as unknown as` on a query *result*: those are now derived from the
    // generated schema and cannot be asserted into agreement.
    .update(patch as Database['public']['Tables']['events']['Update'])
    .eq('id', eventId)
    .eq('owner_id', userId)
    .select()
    .maybeSingle();
  if (error) return dbError(error, 'events:update');
  if (!data) return notFound('Event');
  return ok(toEventModel(data));
}

/**
 * Refuses a series edit that would make an edited occurrence end on or before it
 * starts. An override may store only `localEnd`; its start then follows the
 * series, so moving the series later can pass it.
 *
 * Only newly inverted occurrences count, so a row that was already inverted
 * does not block unrelated edits. Like the check in `overrideOccurrence`, this
 * reads before the write, so a concurrent override can still slip past it.
 */
async function refuseInvertedOverride(
  client: DbClient,
  userId: string,
  eventId: string,
  patch: Record<string, unknown>,
): Promise<Response | null> {
  const { data: master, error: masterErr } = await client
    .from('events')
    .select('*')
    .eq('id', eventId)
    .eq('owner_id', userId)
    .eq('is_master', true)
    .maybeSingle();
  if (masterErr) return dbError(masterErr, 'events:update:master');
  if (!master) return null; // the update itself answers 404

  const { data: overrides, error: overridesErr } = await client
    .from('events')
    .select('*')
    .eq('master_event_id', eventId)
    .eq('is_cancelled', false)
    .is('local_start', null)
    .not('local_end', 'is', null)
    .order('recurrence_exception_date', { ascending: true });
  if (overridesErr) return dbError(overridesErr, 'events:update:overrides');

  const before = mapEventRow(master);
  const after = mapEventRow({ ...master, ...patch } as EventRow);
  const isInverted = (series: typeof before, override: EventRow, date: string): boolean => {
    try {
      const occurrence = expandOccurrences([series, mapEventRow(override)], {
        from: date,
        to: date,
      }).find((o) => o.occurrenceDate === date);
      return occurrence !== undefined && occurrence.localEnd <= occurrence.localStart;
    } catch (error) {
      // A stored rule the engine cannot expand has no occurrence to invert.
      if (error instanceof UnsupportedRRuleError) return false;
      throw error;
    }
  };

  for (const override of overrides ?? []) {
    const date = override.recurrence_exception_date;
    if (!date || !isInverted(after, override, date)) continue;
    if (isInverted(before, override, date)) continue;
    return badRequest(
      `The occurrence on ${date} has its own end time and would end on or before it starts. ` +
        'Change that occurrence first.',
    );
  }
  return null;
}

async function deleteEvent(client: DbClient, userId: string, eventId: string) {
  // `select()` so a delete that matched nothing is reported as 404 rather than
  // a misleading success.
  const { data, error } = await client
    .from('events')
    .delete()
    .eq('id', eventId)
    .eq('owner_id', userId)
    .select('id');
  if (error) return dbError(error, 'events:delete');
  if (!data || data.length === 0) return notFound('Event');
  // 202 with a null payload — EmptyResult, per the contract.
  return ok(null, 202);
}

/** The OccurrenceOverride fields the contract declares, mapped to columns. */
const OVERRIDE_FIELDS: Record<string, string> = {
  title: 'title',
  description: 'description',
  location: 'location',
  localStart: 'local_start',
  localEnd: 'local_end',
  visibility: 'visibility',
  colorLabel: 'color_label',
};

async function overrideOccurrence(
  client: DbClient,
  userId: string,
  eventId: string,
  date: string,
  req: Request,
) {
  // The full master row: needed both for ownership and to resolve the merged
  // occurrence the contract says this route returns.
  const { data: master, error: masterErr } = await client
    .from('events')
    .select('*')
    .eq('id', eventId)
    .eq('owner_id', userId)
    .eq('is_master', true)
    .maybeSingle();
  if (masterErr) return dbError(masterErr, 'events:override:master');
  if (!master) return notFound('Event');

  const body = await readJsonObject(req);
  if (body instanceof Response) return body;

  const validation = validateOccurrenceOverride(body);
  if (validation) return badRequest(validation);

  // Build the jsonb patch of only the keys the request actually named. The
  // three states matter: absent means "keep", present-and-null means "clear".
  const patch: Record<string, unknown> = {};
  for (const clientKey of Object.keys(OVERRIDE_FIELDS)) {
    if (Object.hasOwn(body, clientKey)) patch[clientKey] = body[clientKey];
  }

  // Reject writes the series cannot represent BEFORE persisting: a date the
  // rule never generates is a 404, and a merged window that ends on or before
  // it starts is a 400 (each field can be valid alone — a localEnd-only
  // override landing behind the master's projected start, say). This needs the
  // pre-write state, so it reads the current exception row; unlike the write
  // itself, a stale read here only risks accepting a write that a concurrent
  // edit has just made valid or invalid, not silently discarding a field.
  const { data: existing, error: existingErr } = await client
    .from('events')
    .select('*')
    .eq('master_event_id', eventId)
    .eq('recurrence_exception_date', date)
    .maybeSingle();
  if (existingErr) return dbError(existingErr, 'events:override:existing');

  // `body` is narrowed to an object by the guard above, but a function
  // declaration does not inherit control-flow narrowing, so bind it first.
  const requested = body;
  /** The request's value for an overridable field, or the stored one. */
  const pick = <T,>(clientKey: string, fallback: T): T =>
    Object.hasOwn(requested, clientKey) ? (requested[clientKey] as T) : fallback;

  // Built as a typed `EventRow`, field by field, rather than assembled in a
  // `Record<string, unknown>` and asserted. The dynamic loop this replaces was
  // only possible because the shape was cast away afterwards; writing the
  // overridable fields out means a renamed column fails to compile here too.
  const candidate: EventRow = {
    id: existing?.id ?? '00000000-0000-0000-0000-000000000000',
    owner_id: userId,
    master_event_id: eventId,
    recurrence_exception_date: date,
    is_master: false,
    is_cancelled: false,
    recurrence_rule: null,
    is_variable_schedule: false,
    timezone_id: pick('timezoneId', existing?.timezone_id ?? null),
    title: pick('title', existing?.title ?? null),
    description: pick('description', existing?.description ?? null),
    location: pick('location', existing?.location ?? null),
    local_start: pick('localStart', existing?.local_start ?? null),
    local_end: pick('localEnd', existing?.local_end ?? null),
    visibility: pick('visibility', existing?.visibility ?? null),
    color_label: pick('colorLabel', existing?.color_label ?? null),
  };

  const masterRecord = mapEventRow(master);
  const isVariable = master.is_variable_schedule === true;

  // A variable master has no rule for the engine to expand, so its valid dates
  // are the weeks /occurrences synthesises placeholders for — one predicate,
  // shared, rather than each route deciding for itself.
  if (isVariable && !isVariableWeek(master, date)) {
    return notFound('Occurrence');
  }

  let resolved;
  try {
    // `candidate` is assembled above from the existing row plus the patch, so
    // it is an events row by construction rather than by assertion of a query
    // result.
    resolved = expandOccurrences([masterRecord, mapEventRow(candidate)], {
      from: date,
      to: date,
    }).find((o) => o.occurrenceDate === date);
  } catch (error) {
    if (error instanceof UnsupportedRRuleError) {
      return badRequest(`Stored recurrence rule is not supported: ${error.message}`);
    }
    throw error;
  }
  // On a variable master the engine emits nothing until the week has concrete
  // times, so an absent result there means "still un-entered", not "no such
  // occurrence" — the date was already validated above.
  if (!resolved && !isVariable) return notFound('Occurrence');
  if (resolved && resolved.localEnd <= resolved.localStart) {
    return badRequest('The overridden occurrence would end on or before it starts.');
  }

  // The write is a single INSERT ... ON CONFLICT DO UPDATE inside the database,
  // so the merge is evaluated against the live row. Doing it here as
  // read-then-upsert lost concurrent edits ~42% of the time — see
  // 20260904000001.
  // No `.maybeSingle()`: 20260904000001 declares `returns public.events`, a
  // composite rather than a set, so PostgREST already answers with one object.
  // Asking for a single row on top of that types `data` as `never` and hides
  // whatever the row really is — the same inference collapse the concatenated
  // column lists caused (AD-11). A composite-returning function that resolves
  // to NULL still yields `null` here, so the `!written` guard below is
  // unchanged.
  const { data: written, error } = await client.rpc('override_occurrence', {
    p_master_id: eventId,
    p_date: date,
    // The RPC's parameter is `jsonb`, so the generated signature wants `Json`.
    // The patch is built from OVERRIDE_FIELDS above and its values came from a
    // parsed JSON body, so it is Json by construction.
    p_patch: patch as Json,
  });
  if (error) return dbError(error, 'events:override');
  if (!written) return notFound('Event');

  // Re-resolve from what was actually persisted rather than from the candidate,
  // so the response reflects the merge the database performed — including any
  // field a concurrent PATCH set.
  const finalRecord = mapEventRow(written);
  const final = expandOccurrences([masterRecord, finalRecord], { from: date, to: date }).find(
    (o) => o.occurrenceDate === date,
  );

  // EventOccurrenceResult, per the contract.
  if (final) {
    // Concrete times, so this is no longer a placeholder even on a variable
    // master — matching what /occurrences serves for the date after the write.
    return ok({ ...final, isVariableSchedule: false });
  }

  // Variable master, week still un-entered: return the placeholder the
  // calendar will show, so the client sees the same object either way.
  return ok(
    variablePlaceholder(
      master,
      date,
      written,
    ),
  );
}

async function cancelOccurrence(
  client: DbClient,
  userId: string,
  eventId: string,
  date: string,
) {
  const { data: master, error: masterErr } = await client
    .from('events')
    .select('id')
    .eq('id', eventId)
    .eq('owner_id', userId)
    .eq('is_master', true)
    .maybeSingle();
  if (masterErr) return dbError(masterErr, 'events:cancel:master');
  if (!master) return notFound('Event');

  const row = {
    owner_id: userId,
    master_event_id: eventId,
    recurrence_exception_date: date,
    is_master: false,
    is_cancelled: true,
  };

  const { error } = await client
    .from('events')
    .upsert(row, { onConflict: 'master_event_id,recurrence_exception_date' });

  if (error) return dbError(error, 'events:cancel');
  // 202 with a null payload — EmptyResult, per the contract.
  return ok(null, 202);
}

// ---------------------------------------------------------------------------
// Validation
// ---------------------------------------------------------------------------

/**
 * Reject an RRULE the engine cannot expand.
 *
 * Without this, an unsupported rule is stored happily and then blows up (or,
 * worse, silently yields nothing) every time the calendar is read. Validating
 * on write keeps bad rules out of the database entirely.
 */
function validateRecurrenceRule(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== 'string' || value.trim() === '') {
    return '"recurrenceRule" must be a non-empty RRULE string or null.';
  }
  try {
    parseRRule(value);
  } catch (error) {
    if (error instanceof UnsupportedRRuleError) {
      return `"recurrenceRule" is not supported: ${error.message}`;
    }
    return '"recurrenceRule" is not a valid RRULE.';
  }
  return null;
}

function validateEventWrite(body: Record<string, unknown>): string | null {
  if (typeof body.title !== 'string' || body.title.trim() === '') return '"title" is required.';
  if (typeof body.localStart !== 'string' || !LOCAL_DT_RE.test(body.localStart)) {
    return '"localStart" is required as YYYY-MM-DDTHH:mm[:ss].';
  }
  if (typeof body.localEnd !== 'string' || !LOCAL_DT_RE.test(body.localEnd)) {
    return '"localEnd" is required as YYYY-MM-DDTHH:mm[:ss].';
  }
  // Naive wall-clock strings of equal shape compare correctly as strings.
  if (body.localEnd <= body.localStart) return '"localEnd" must be after "localStart".';

  const tzError = validateTimezone(body.timezoneId);
  if (tzError) return tzError;

  if (!VISIBILITIES.includes(body.visibility as string)) {
    return `"visibility" must be one of: ${VISIBILITIES.join(', ')}.`;
  }

  const ruleError = validateRecurrenceRule(body.recurrenceRule);
  if (ruleError) return ruleError;

  if (body.isVariableSchedule === true && body.recurrenceRule) {
    return 'A variable-schedule event must not also carry a "recurrenceRule".';
  }
  return null;
}

/** Only validates the fields actually present in a PATCH body. */
function validateEventPatch(body: Record<string, unknown>): string | null {
  if ('title' in body && (typeof body.title !== 'string' || body.title.trim() === '')) {
    return '"title" must be a non-empty string.';
  }
  if (
    'localStart' in body &&
    (typeof body.localStart !== 'string' || !LOCAL_DT_RE.test(body.localStart))
  ) {
    return '"localStart" must be YYYY-MM-DDTHH:mm[:ss].';
  }
  if (
    'localEnd' in body &&
    (typeof body.localEnd !== 'string' || !LOCAL_DT_RE.test(body.localEnd))
  ) {
    return '"localEnd" must be YYYY-MM-DDTHH:mm[:ss].';
  }
  if (
    typeof body.localStart === 'string' &&
    typeof body.localEnd === 'string' &&
    body.localEnd <= body.localStart
  ) {
    return '"localEnd" must be after "localStart".';
  }
  if ('timezoneId' in body) {
    const tzError = validateTimezone(body.timezoneId);
    if (tzError) return tzError;
  }
  if ('visibility' in body && !VISIBILITIES.includes(body.visibility as string)) {
    return `"visibility" must be one of: ${VISIBILITIES.join(', ')}.`;
  }
  if ('recurrenceRule' in body) {
    const ruleError = validateRecurrenceRule(body.recurrenceRule);
    if (ruleError) return ruleError;
  }
  return null;
}

/**
 * An override is sparse — every declared field is optional, but the contract's
 * `OccurrenceOverride` sets `additionalProperties: false` and `minProperties: 1`,
 * so an empty body and undeclared keys (previously `timezoneId` and `sharedWith`
 * were silently persisted) are rejected rather than absorbed.
 */
function validateOccurrenceOverride(body: Record<string, unknown>): string | null {
  const keys = Object.keys(body);
  if (keys.length === 0) return 'An override must set at least one field.';
  // Object.hasOwn, not `in`: `in` walks the prototype chain, so a body of
  // {"toString": 1} was accepted as a known field, set nothing, and still
  // upserted is_cancelled:false — quietly reinstating a cancelled occurrence
  // and answering 200 for a request that named no real field at all.
  const unknown = keys.filter((k) => !Object.hasOwn(OVERRIDE_FIELDS, k));
  if (unknown.length > 0) {
    return `Unknown field(s) for an occurrence override: ${unknown.join(', ')}.`;
  }

  if ('title' in body && (typeof body.title !== 'string' || body.title.trim() === '')) {
    return '"title" must be a non-empty string.';
  }
  for (const key of ['description', 'location', 'colorLabel'] as const) {
    if (key in body && body[key] !== null && typeof body[key] !== 'string') {
      return `"${key}" must be a string or null.`;
    }
  }
  for (const key of ['localStart', 'localEnd'] as const) {
    if (key in body && (typeof body[key] !== 'string' || !LOCAL_DT_RE.test(body[key] as string))) {
      return `"${key}" must be YYYY-MM-DDTHH:mm[:ss].`;
    }
  }
  if (
    typeof body.localStart === 'string' &&
    typeof body.localEnd === 'string' &&
    body.localEnd <= body.localStart
  ) {
    return '"localEnd" must be after "localStart".';
  }
  if ('visibility' in body && !VISIBILITIES.includes(body.visibility as string)) {
    return `"visibility" must be one of: ${VISIBILITIES.join(', ')}.`;
  }
  return null;
}
