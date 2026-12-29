import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { ChinaWorkdayCalendar, resolveLocalDateTimeMs } from '../src/calendar.js';
import { createHostHandler } from '../src/http-handler.js';
import { CnWorkdayScheduleService } from '../src/service.js';

function createMockEnv(initialNowMs) {
  const tempCache = mkdtempSync(path.join(tmpdir(), 'cnws-svc-'));
  let nowMs = initialNowMs;
  let rules = {};
  let autoFetch = false;
  let editCount = 0;
  let injectOneConflict = false;

  const tasks = new Map();
  tasks.set('schedule-weekly-1', {
    id: 'schedule-weekly-1',
    kind: 'rrule',
    title: '生成工作周报',
    prompt: '生成周报',
    rrule: 'DTSTART;TZID=Asia/Shanghai:20261204T190000\nRRULE:FREQ=DAILY;COUNT=1',
    scheduledAt: new Date(resolveLocalDateTimeMs('2026-12-04', '19:00')).toISOString(),
    status: 'active',
    target: { kind: 'new', create: {} },
    updatedAt: '2026-11-30T03:00:00.000Z',
  });

  const schedule = {
    async catalog() {
      return [...tasks.values()];
    },
    async view({ id }) {
      return tasks.get(id) ?? { id, code: 'schedule_not_found' };
    },
    async edit(req) {
      const current = tasks.get(req.id);
      if (!current) return { id: req.id, code: 'schedule_not_found' };
      if (injectOneConflict) {
        injectOneConflict = false;
        return { id: req.id, code: 'schedule_conflict' };
      }
      if (req.expectedUpdatedAt && req.expectedUpdatedAt !== current.updatedAt) {
        return { id: req.id, code: 'schedule_conflict' };
      }
      editCount++;
      const rrule = req.patch.timing?.rrule ?? current.rrule;
      const m = /:(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})/.exec(rrule);
      const scheduledAt = m
        ? new Date(resolveLocalDateTimeMs(`${m[1]}-${m[2]}-${m[3]}`, `${m[4]}:${m[5]}`)).toISOString()
        : current.scheduledAt;
      const updated = {
        ...current,
        kind: 'rrule',
        rrule,
        scheduledAt,
        status: req.patch.active === false ? 'paused' : 'active',
        updatedAt: new Date(nowMs + editCount).toISOString(),
      };
      tasks.set(req.id, updated);
      return updated;
    },
  };

  const service = new CnWorkdayScheduleService({
    calendar: new ChinaWorkdayCalendar({ cacheDir: tempCache }),
    getSchedule: () => schedule,
    readRules: () => rules,
    writeRules: async next => {
      rules = next;
    },
    readAutoFetch: () => autoFetch,
    writeAutoFetch: async v => {
      autoFetch = v;
    },
    now: () => nowMs,
  });

  return {
    service,
    tasks,
    getEditCount: () => editCount,
    setNow: ms => {
      nowMs = ms;
    },
    triggerConflictOnce: () => {
      injectOneConflict = true;
    },
    cleanup: () => rmSync(tempCache, { recursive: true, force: true }),
  };
}

test('bind, noop when aligned, auto-advance on ended delivery (even with early jitter), and respect manual pause', async () => {
  const env = createMockEnv(resolveLocalDateTimeMs('2026-11-30', '11:00'));
  try {
    // 1. Bind weekly report task -> already aligned to 2026-12-04 19:00 -> noop!
    const bindRes = await env.service.bindTask('schedule-weekly-1', {
      mode: 'workweek_last_day',
      time: '19:00',
      timeZone: 'Asia/Shanghai',
    });
    assert.equal(bindRes.ok, true);
    assert.equal(bindRes.sync.action, 'noop');
    assert.equal(env.getEditCount(), 0);

    // 2. Simulate delivery on Fri 2026-12-04 18:59:59.500 (500ms early timer jitter!)
    const targetMs = resolveLocalDateTimeMs('2026-12-04', '19:00');
    env.setNow(targetMs - 500);
    const t = env.tasks.get('schedule-weekly-1');
    env.tasks.set('schedule-weekly-1', {
      ...t,
      status: 'ended',
      lastDelivery: {
        scheduledAt: new Date(targetMs).toISOString(),
        deliveredAt: new Date(targetMs - 500).toISOString(),
        targetSessionId: 'session-test-1',
      },
      updatedAt: new Date(targetMs - 500).toISOString(),
    });

    const syncRes = await env.service.syncNow('schedule_changed');
    assert.equal(syncRes.items[0].action, 'advanced');
    assert.equal(syncRes.items[0].nextDate, '2026-12-11');
    assert.equal(env.tasks.get('schedule-weekly-1').status, 'active');
    assert.equal(env.getEditCount(), 1);

    // 3. Subsequent sync (e.g. manual Run Now or self-edit notification) is a noop
    const noopRes = await env.service.syncNow('schedule_changed');
    assert.equal(noopRes.items[0].action, 'noop');
    assert.equal(env.getEditCount(), 1);

    // 4. User manually pauses the task -> reconciler & rule edits MUST NOT force-resume it
    const cur = env.tasks.get('schedule-weekly-1');
    env.tasks.set('schedule-weekly-1', { ...cur, status: 'paused' });
    const pausedRes = await env.service.syncNow('schedule_changed');
    assert.equal(pausedRes.items[0].action, 'skipped');
    assert.equal(env.tasks.get('schedule-weekly-1').status, 'paused');

    const editWhilePaused = await env.service.bindTask('schedule-weekly-1', {
      mode: 'workweek_last_day',
      time: '18:30',
      timeZone: 'Asia/Shanghai',
    });
    assert.equal(editWhilePaused.ok, true);
    assert.equal(editWhilePaused.sync.action, 'skipped');
    assert.equal(env.tasks.get('schedule-weekly-1').status, 'paused');

    // 5. After user resumes the task, conflict retry succeeds on second attempt and aligns to 18:30
    env.tasks.set('schedule-weekly-1', { ...env.tasks.get('schedule-weekly-1'), status: 'active' });
    env.triggerConflictOnce();
    const retryRes = await env.service.syncNow('schedule_changed');
    assert.equal(retryRes.items[0].action, 'aligned');
    assert.equal(retryRes.items[0].nextTime, '18:30');
    assert.equal(env.tasks.get('schedule-weekly-1').status, 'active');

    // 6. Unbind removes the rule
    const unbindRes = await env.service.unbindTask('schedule-weekly-1');
    assert.equal(unbindRes.ok, true);
    assert.equal(unbindRes.removed, true);
    const status = await env.service.getStatus();
    assert.equal(status.tasks[0].binding, null);
  } finally {
    env.cleanup();
  }
});

test('status computes one preview per normalized schedule, scoped to one request', async t => {
  const env = createMockEnv(resolveLocalDateTimeMs('2026-12-04', '18:59'));
  t.after(env.cleanup);
  const { service, tasks } = env;
  const rules = {};
  tasks.clear();
  for (const [id, options] of Object.entries({
    a: {}, b: { enabled: false }, c: { time: '18:00' }, d: { timeZone: 'UTC' }, e: { mode: 'every_workday' },
  })) {
    tasks.set(id, { id, status: 'active' });
    rules[id] = options;
  }
  service.readRules = () => rules;
  const preview = t.mock.method(service.calendar, 'previewOccurrences');
  const first = await service.getStatus();
  assert.equal(preview.mock.callCount(), 4);
  const [a, b] = first.tasks;
  assert.deepEqual(a.upcoming, b.upcoming);
  a.upcoming[0].workweek.start = 'changed';
  assert.notEqual(b.upcoming[0].workweek.start, 'changed');
  assert.equal(b.upcoming[0].date, '2026-12-04');
  env.setNow(resolveLocalDateTimeMs('2026-12-04', '19:00'));
  const updated = await service.getStatus();
  assert.equal(preview.mock.callCount(), 8);
  assert.equal(updated.tasks[1].upcoming[0].date, '2026-12-11');
});

test('panel status shares only the displayed preview fields and expires drafts at a minute or calendar change', async t => {
  const env = createMockEnv(resolveLocalDateTimeMs('2026-12-04', '18:59'));
  t.after(env.cleanup);
  const { service, tasks } = env;
  tasks.clear();
  for (const id of ['a', 'b', 'c', 'd']) tasks.set(id, { id, status: 'active', kind: 'rrule', rrule: 'private' });
  service.readRules = () => ({ a: {}, b: { enabled: false }, c: { time: '18:00' } });
  const panel = () => service.getStatus({ panel: true });
  const first = await panel();
  assert.deepEqual(first.tasks.map(task => task.previewIndex), [0, 0, 1, null]);
  assert.equal(first.previews.length, 2);
  assert.equal(first.previews[0].length, 5);
  assert.equal(first.previews[0][0].date, '2026-12-04');
  assert.equal(first.previews[0][0].workweek.start, '2026-11-30');
  assert.equal(first.previews[0][0].rrule, undefined);
  assert.equal(first.tasks[0].upcoming, undefined);
  assert.equal(first.tasks[0].rrule, undefined);
  const summary = t.mock.method(service.calendar, 'getWorkweekSummary');
  const result = service.preview({ count: 5, panel: true });
  assert.deepEqual(result.occurrences, first.previews[0]);
  assert.equal(summary.mock.callCount(), 0);
  assert.equal((await panel()).previewVersion, first.previewVersion);
  service.calendar.clearMemoryCache();
  const refreshed = await panel();
  assert.notEqual(refreshed.previewVersion, first.previewVersion);
  env.setNow(resolveLocalDateTimeMs('2026-12-04', '19:00'));
  const later = await panel();
  assert.notEqual(later.previewVersion, refreshed.previewVersion);
  assert.equal(later.previews[0][0].date, '2026-12-11');
});

test('a batch can confirm aligned tasks in one catalog read, but must view incomplete rows and recheck before writing', async t => {
  const env = createMockEnv(resolveLocalDateTimeMs('2026-11-30', '11:00'));
  t.after(env.cleanup);
  const { service, tasks } = env;
  const schedule = service.getSchedule();
  const sample = tasks.get('schedule-weekly-1');
  tasks.clear();
  const rules = {};
  for (let i = 0; i < 80; i++) {
    const id = 'id-' + i;
    tasks.set(id, { ...sample, id, lastDelivery: null });
    rules[id] = { time: '19:00' };
  }
  service.readRules = () => rules;
  const view = t.mock.method(schedule, 'view');
  const catalog = t.mock.method(schedule, 'catalog');
  const next = t.mock.method(service.calendar, 'nextOccurrence');
  assert.ok((await service.syncNow()).items.every(item => item.action === 'noop'));
  assert.equal(catalog.mock.callCount(), 1);
  assert.equal(view.mock.callCount(), 0);
  assert.equal(next.mock.callCount(), 1);
  const stale = structuredClone([...tasks.values()]);
  stale[0].rrule = 'old';
  delete stale[1].lastDelivery;
  tasks.get('id-0').status = 'paused';
  catalog.mock.mockImplementationOnce(async () => stale);
  const second = await service.syncNow();
  assert.equal(second.items[0].reason, 'Task is paused');
  assert.deepEqual(view.mock.calls.map(c => c.arguments[0].id), ['id-0', 'id-1']);
  assert.equal(env.getEditCount(), 0);
  catalog.mock.mockImplementationOnce(async () => { throw new Error('no catalog'); });
  await service.syncNow();
  assert.equal(view.mock.callCount(), 82);
});

test('a few enabled bindings use direct lookups without building the host catalog', async t => {
  const env = createMockEnv(resolveLocalDateTimeMs('2026-11-30', '11:00'));
  t.after(env.cleanup);
  const { service, tasks } = env;
  const task = tasks.get('schedule-weekly-1');
  tasks.set('second', { ...task, id: 'second' });
  service.readRules = () => ({ [task.id]: {}, off: { enabled: false }, second: {}, missing: {} });
  const catalog = t.mock.method(service.getSchedule(), 'catalog');
  const view = t.mock.method(service.getSchedule(), 'view');
  const result = await service.syncNow();
  assert.deepEqual(result.items.map(item => item.action), ['noop', 'skipped', 'noop', 'missing']);
  assert.equal(catalog.mock.callCount(), 0);
  assert.deepEqual(view.mock.calls.map(call => call.arguments[0].id), [task.id, 'second', 'missing']);
  assert.equal(env.getEditCount(), 0);
});

test('a full never-delivered catalog entry can confirm a no-op, but partial rows and changes need view()', async t => {
  const env = createMockEnv(resolveLocalDateTimeMs('2026-11-30', '11:00'));
  t.after(env.cleanup);
  const { service, tasks } = env;
  const sample = tasks.get('schedule-weekly-1');
  tasks.clear();
  const ids = ['new', 'complete', 'partial', 'stale', 'moved', 'change'];
  for (const id of ids) tasks.set(id, { ...sample, id, involvedSessionIds: [] });
  service.readRules = () => Object.fromEntries(ids.map(id => [id, {}]));
  const schedule = service.getSchedule();
  const rows = structuredClone(await schedule.catalog());
  delete rows[2].prompt;
  rows[3].rrule = 'outdated';
  rows[4].scheduledAt = new Date(0).toISOString();
  rows[5].rrule = 'old';
  tasks.get('stale').status = 'paused';
  tasks.get('change').rrule = 'old';
  t.mock.method(schedule, 'catalog', async () => rows);
  const view = t.mock.method(schedule, 'view');
  const result = await service.syncNow();
  assert.deepEqual(result.items.map(item => item.action), ['noop', 'noop', 'noop', 'skipped', 'noop', 'aligned']);
  assert.deepEqual(view.mock.calls.map(call => call.arguments[0].id), ['partial', 'stale', 'moved', 'change']);
  assert.equal(env.getEditCount(), 1);
});

test('a delivery just before the trigger overrides a catalog row without delivery history', async t => {
  const env = createMockEnv(resolveLocalDateTimeMs('2026-12-04', '19:00') - 500);
  t.after(env.cleanup);
  const { service, tasks } = env;
  const template = tasks.get('schedule-weekly-1');
  tasks.clear();
  for (const id of ['a', 'b', 'c', 'd']) tasks.set(id, { ...template, id, involvedSessionIds: [] });
  service.readRules = () => ({ a: {}, b: {}, c: {}, d: {} });
  const schedule = service.getSchedule();
  const rows = structuredClone(await schedule.catalog());
  t.mock.method(schedule, 'catalog', async () => rows);
  Object.assign(tasks.get('a'), { status: 'ended', lastDelivery: { scheduledAt: template.scheduledAt } });
  const result = await service.syncNow();
  assert.equal(result.items[0].action, 'advanced');
  assert.equal(result.items[0].nextDate, '2026-12-11');
  assert.equal(env.getEditCount(), 1);
});

test('delivery anchors stay independent and conflict retries crossing the trigger use the new clock', async t => {
  const target = resolveLocalDateTimeMs('2026-12-04', '19:00');
  const env = createMockEnv(target - 100);
  t.after(env.cleanup);
  const { service, tasks } = env;
  const sample = tasks.get('schedule-weekly-1');
  tasks.clear();
  for (const id of ['early', 'waiting', 'conflict']) {
    tasks.set(id, { ...sample, id, status: 'ended', lastDelivery: id === 'early' ? { scheduledAt: sample.scheduledAt } : null });
  }
  service.readRules = () => ({ early: {}, waiting: {}, conflict: {} });
  const schedule = service.getSchedule();
  const edit = schedule.edit;
  const attempts = [];
  schedule.edit = async req => {
    if (req.id === 'conflict') {
      attempts.push(req.patch.timing.rrule);
      if (attempts.length === 1) {
        env.setNow(target);
        return { code: 'schedule_conflict' };
      }
    }
    return edit(req);
  };
  const { items } = await service.syncNow();
  assert.deepEqual(items.map(item => item.nextDate), ['2026-12-11', '2026-12-04', '2026-12-11']);
  assert.match(attempts[0], /20261204T190000/);
  assert.match(attempts[1], /20261211T190000/);
  assert.equal(env.getEditCount(), 3);
});

test('paused tasks avoid downloads and a pause during holiday download wins over a pending edit', async t => {
  const env = createMockEnv(resolveLocalDateTimeMs('2027-09-01', '10:00'));
  t.after(env.cleanup);
  const { service, tasks } = env;
  const task = tasks.get('schedule-weekly-1');
  const schedule = service.getSchedule();
  service.readRules = () => ({ [task.id]: {} });
  service.readAutoFetch = () => true;
  const view = t.mock.method(schedule, 'view');
  const fetch = t.mock.method(service.calendar, 'fetchYear', async year => {
    tasks.set(task.id, { ...task, status: 'paused' });
    return { year, ok: true };
  });
  task.status = 'paused';
  await service.syncNow();
  assert.equal(fetch.mock.callCount(), 0);
  task.status = 'ended';
  assert.equal((await service.syncNow()).items[0].action, 'skipped');
  assert.equal(fetch.mock.callCount(), 1);
  assert.equal(view.mock.callCount(), 3);
  assert.equal(env.getEditCount(), 0);
});

test('the year check rolls forward at local midnight during a single sync', async t => {
  const midnight = resolveLocalDateTimeMs('2027-01-01', '00:00');
  const env = createMockEnv(midnight - 1);
  t.after(env.cleanup);
  const { service, tasks } = env;
  const template = tasks.get('schedule-weekly-1');
  tasks.set('second', { ...template, id: 'second' });
  service.readRules = () => ({ [template.id]: {}, second: {} });
  service.readAutoFetch = () => true;
  const schedule = service.getSchedule();
  const view = schedule.view;
  schedule.view = async args => {
    if (args.id === 'second') env.setNow(midnight);
    return view(args);
  };
  const fetch = t.mock.method(service.calendar, 'fetchYear', async year => ({ year, ok: false, error: 'offline' }));
  await service.syncNow();
  assert.deepEqual(fetch.mock.calls.map(call => call.arguments[0]), [2028]);
});

test('background notifications coalesce while queued but not across a running pass or manual sync', async t => {
  const env = createMockEnv(0);
  t.after(env.cleanup);
  const { service } = env;
  const calls = [];
  const gate = Promise.withResolvers();
  t.mock.method(service, 'reconcileAllUnlocked', async reason => {
    calls.push(reason);
    if (calls.length === 1) await gate.promise;
  });
  const first = service.requestAutoSync('startup');
  assert.equal(service.requestAutoSync('schedule_changed'), first);
  await Promise.resolve();
  assert.deepEqual(calls, ['startup']);
  const second = service.requestAutoSync('schedule_changed');
  assert.notEqual(second, first);
  for (let i = 0; i < 50; i++) assert.equal(service.requestAutoSync('schedule_changed'), second);
  const manual = service.syncNow('manual');
  gate.resolve();
  await Promise.all([first, second, manual]);
  assert.deepEqual(calls, ['startup', 'schedule_changed', 'manual']);
});

test('a no-op releases the queue during prefetch, then a cross-year workweek joins the same download', async t => {
  const env = createMockEnv(resolveLocalDateTimeMs('2027-03-04', '10:00'));
  t.after(env.cleanup);
  const { service, tasks } = env;
  const task = tasks.get('schedule-weekly-1');
  const align = () => {
    const next = service.calendar.nextOccurrence({}, service.now());
    Object.assign(task, { rrule: next.rrule, scheduledAt: next.isoUtc });
    return next.date;
  };
  service.readRules = () => ({ [task.id]: {} });
  service.readAutoFetch = () => true;
  const gate = Promise.withResolvers();
  const requests = [];
  service.calendar.fetchImpl = async url => {
    requests.push(url);
    await gate.promise;
    return { ok: true, json: async () => ({
      year: 2028, days: [{ date: '2028-01-01', isOffDay: false, name: 'test' }],
    }) };
  };
  assert.equal(align(), '2027-03-05');
  let first, second;
  const initial = service.requestAutoSync('startup').then(result => { first = result; });
  const repeat = service.syncNow().then(result => { second = result; });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(first?.items[0].action, 'noop');
  assert.equal(second?.items[0].action, 'noop');
  assert.equal(requests.length, 1);
  env.setNow(resolveLocalDateTimeMs('2027-12-29', '10:00'));
  assert.equal(align(), '2027-12-31');
  let finished = false;
  const boundary = service.syncNow().then(result => { finished = true; return result; });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(finished, false);
  assert.equal(env.getEditCount(), 0);
  gate.resolve();
  await Promise.all([initial, repeat]);
  const { items } = await boundary;
  assert.equal(items[0].nextDate, '2028-01-01');
  assert.equal(env.getEditCount(), 1);
  assert.equal(requests.length, 1);
  assert.equal(service.pendingHolidayYears.size, 0);
});

test('turning off automatic downloads still joins a pending calendar for a binding and panel refresh', async t => {
  const env = createMockEnv(resolveLocalDateTimeMs('2027-12-24', '10:00'));
  t.after(env.cleanup);
  const { service, tasks } = env;
  const task = tasks.get('schedule-weekly-1');
  const next = service.calendar.nextOccurrence({}, service.now());
  Object.assign(task, { rrule: next.rrule, scheduledAt: next.isoUtc });
  const gate = Promise.withResolvers();
  let downloads = 0;
  service.calendar.fetchImpl = async () => {
    downloads++;
    await gate.promise;
    return { ok: true, json: async () => ({
      year: 2028, days: [{ date: '2028-01-03', isOffDay: true, name: 'test' }],
    }) };
  };
  await service.bindTask(task.id, {});
  await service.setAutoFetchHolidays(true);
  const run = service.syncNow();
  await new Promise(resolve => setImmediate(resolve));
  const panel = await service.getStatus({ panel: true });
  assert.equal(panel.calendarPending, true);
  assert.equal((await service.getStatus()).calendarPending, undefined);
  let fresh;
  const read = service.getStatus({ panel: true, waitForCalendar: true }).then(data => { fresh = data; });
  const disable = service.setAutoFetchHolidays(false);
  env.setNow(resolveLocalDateTimeMs('2027-12-31', '20:00'));
  const bind = service.bindTask(task.id, { mode: 'every_workday' });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(service.readAutoFetch(), false);
  assert.equal(fresh, undefined);
  assert.equal(env.getEditCount(), 0);
  gate.resolve();
  const [, , , result] = await Promise.all([run, read, disable, bind]);
  assert.equal(result.sync.nextDate, '2028-01-04');
  assert.equal(fresh.calendarPending, undefined);
  assert.notEqual(fresh.previewVersion, panel.previewVersion);
  assert.equal(downloads, 1);
  assert.equal(env.getEditCount(), 1);
});

test('auto-fetch starts two missing years together and rechecks a pause after both finish', async t => {
  const env = createMockEnv(resolveLocalDateTimeMs('2029-03-01', '10:00'));
  t.after(env.cleanup);
  const { service, tasks } = env;
  const task = tasks.get('schedule-weekly-1');
  service.readRules = () => ({ [task.id]: {} });
  service.readAutoFetch = () => true;
  const gates = new Map();
  t.mock.method(service.calendar, 'fetchYear', async year => {
    const gate = Promise.withResolvers();
    gates.set(year, gate);
    return gate.promise;
  });
  const run = service.syncNow();
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual([...gates.keys()], [2029, 2030]);
  gates.get(2030).resolve({ year: 2030, ok: true });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(env.getEditCount(), 0);
  tasks.set(task.id, { ...task, status: 'paused' });
  gates.get(2029).resolve({ year: 2029, ok: false, error: 'offline' });
  assert.equal((await run).items[0].reason, 'Task is paused');
  assert.equal(env.getEditCount(), 0);
  assert.equal(service.pendingHolidayYears.size, 0);
});

test('manual holiday refresh shares an in-flight year, limits concurrent downloads and preserves result order', async t => {
  const env = createMockEnv(resolveLocalDateTimeMs('2027-01-04', '09:00'));
  t.after(env.cleanup);
  const { service, tasks } = env;
  const task = tasks.get('schedule-weekly-1');
  const next = service.calendar.nextOccurrence({}, service.now());
  Object.assign(task, { rrule: next.rrule, scheduledAt: next.isoUtc });
  service.readRules = () => ({ [task.id]: {} });
  service.readAutoFetch = () => true;
  const gate = Promise.withResolvers();
  const started = [];
  let active = 0, peak = 0;
  t.mock.method(service.calendar, 'fetchYear', async year => {
    started.push(year);
    peak = Math.max(peak, ++active);
    if (year === 2028) await gate.promise;
    else await new Promise(resolve => setImmediate(resolve));
    active--;
    if (year === 2030) throw new Error('offline');
    return { year, ok: true };
  });
  const automatic = service.syncNow();
  const manual = service.refreshHolidays([2027, 2030, 2028, 1999, 2029, 2028]);
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(started, [2028, 2027]);
  gate.resolve();
  await automatic;
  const result = await manual;
  assert.deepEqual(started, [2028, 2027, 2030, 2029]);
  assert.equal(peak, 2);
  assert.deepEqual(result.results.map(row => row.year), [2027, 2030, 2028, 2029]);
  assert.deepEqual(result.results[1], { year: 2030, ok: false, error: 'offline' });
  assert.equal(result.sync.items[0].action, 'noop');
  assert.equal(env.getEditCount(), 0);
  assert.equal(service.pendingHolidayYears.size, 0);
});

test('failed refresh does not fetch the same missing year twice in one pass', async t => {
  const env = createMockEnv(resolveLocalDateTimeMs('2027-09-01', '10:00'));
  t.after(env.cleanup);
  const { service } = env;
  service.readRules = () => ({ 'schedule-weekly-1': {} });
  service.readAutoFetch = () => true;
  const fetch = t.mock.method(service.calendar, 'fetchYear', async year => ({ year, ok: false, error: 'offline' }));
  const summary = t.mock.method(service.calendar, 'getWorkweekSummary');
  await service.refreshHolidays([2028, 2028]);
  assert.equal(fetch.mock.callCount(), 1);
  assert.equal(fetch.mock.calls[0].arguments[0], 2028);
  await service.syncNow();
  assert.equal(fetch.mock.callCount(), 2, 'a later automatic pass can try again');
  assert.equal(summary.mock.callCount(), 0, 'scheduling does not compute UI summaries');
});

function httpCaller(handler) {
  return async (method, url, headers = {}, body = null, peer) => {
    const req = Readable.from(body === null ? [] : [Buffer.from(JSON.stringify(body))]);
    Object.assign(req, { method, url, headers });
    const res = {
      writeHead(status, responseHeaders) { this.status = status; this.headers = responseHeaders; },
      end(chunk) { this.body = String(chunk ?? ''); },
    };
    await handler(req, res, peer);
    return res;
  };
}

test('DSH 0.4 accepts the authenticated peer for all scheduler routes without a second login check', async t => {
  const env = createMockEnv(resolveLocalDateTimeMs('2026-11-30', '11:00'));
  t.after(env.cleanup);
  let lookups = 0;
  const call = httpCaller(createHostHandler(env.service, () => { lookups++; return {}; }));
  const peer = { signal: new AbortController().signal };
  const get = path => call('GET', '/dsh-cn-workday-schedule' + path, {}, null, peer);
  const post = (path, body, headers = {}) => call('POST', '/dsh-cn-workday-schedule' + path, headers, body, peer);
  const taskId = 'schedule-weekly-1';
  const status = await get('/status?view=panel');
  assert.equal(status.status, 200);
  assert.equal(JSON.parse(status.body).tasks[0].id, taskId);
  assert.equal((await get('/preview?view=panel')).status, 200);
  // The desktop proxy can strip Origin before forwarding to the Host.
  const bind = await post('/bind', { taskId, rule: { mode: 'every_workday', time: '19:00' } });
  assert.equal(bind.status, 200);
  assert.equal(JSON.parse(bind.body).sync.action, 'aligned');
  assert.equal((await post('/sync', {}, { 'sec-fetch-site': 'same-origin', host: 'localhost', origin: 'http://localhost' })).status, 200);
  assert.equal((await post('/unbind', { taskId })).status, 200);
  env.service.refreshHolidays = async years => ({ ok: true, years });
  const refresh = await post('/refresh-holidays', { year: 2027 });
  assert.deepEqual(JSON.parse(refresh.body).years, [2027]);
  const settings = await post('/settings', { autoFetchHolidays: true }, { origin: 'dsh-app://app', host: 'localhost' });
  assert.equal(settings.status, 200);
  assert.equal(JSON.parse(settings.body).autoFetchHolidays, true);
  assert.equal(lookups, 0);
});

test('invalid peers cannot fall back to legacy authentication or expose tasks, and writes still check origin', async t => {
  const env = createMockEnv(resolveLocalDateTimeMs('2026-11-30', '11:00'));
  t.after(env.cleanup);
  const call = httpCaller(createHostHandler(env.service, () => ({ requestRejection: () => undefined })));
  const controller = new AbortController();
  const peer = { signal: controller.signal };
  const update = (identity, headers = {}) => call('POST', '/dsh-cn-workday-schedule/settings', headers, { autoFetchHolidays: true }, identity);
  for (const headers of [
    { 'sec-fetch-site': 'cross-site', origin: 'dsh-app://app' },
    { 'sec-fetch-site': 'same-site' },
    { host: 'localhost', origin: 'https://other.example' },
    { host: 'localhost', origin: 'file://localhost' },
    { origin: 'https://other.example' },
  ]) {
    assert.equal((await update(peer, headers)).status, 403);
  }
  controller.abort();
  for (const identity of [peer, null, {}, { signal: {} }]) {
    const denied = await call('GET', '/dsh-cn-workday-schedule/status', {}, null, identity);
    assert.equal(denied.status, 401);
    assert.doesNotMatch(denied.body, /schedule-weekly-1/);
    assert.equal((await update(identity)).status, 401);
  }
  assert.equal((await env.service.getStatus()).autoFetchHolidays, false);
});

test('legacy HTTP host handler authorizes reads and writes before handling requests', async () => {
  const env = createMockEnv(resolveLocalDateTimeMs('2026-11-30', '11:00'));
  try {
    let connection = { requestRejection: () => undefined };
    const handler = createHostHandler(env.service, () => connection);

    const callHttp = httpCaller(handler);

    const st = await callHttp('GET', '/dsh-cn-workday-schedule/status');
    assert.equal(st.status, 200);
    const parsedSt = JSON.parse(st.body);
    assert.equal(parsedSt.ok, true);
    assert.equal(parsedSt.tasks.length, 1);

    const preview = await callHttp('GET', '/dsh-cn-workday-schedule/preview');
    assert.equal(preview.status, 200);
    assert.ok(JSON.parse(preview.body).occurrences[0].rrule);
    const panel = await callHttp('GET', '/dsh-cn-workday-schedule/status?view=panel');
    assert.ok(Array.isArray(JSON.parse(panel.body).previews));
    const draft = await callHttp('GET', '/dsh-cn-workday-schedule/preview?view=panel&count=5');
    assert.equal(JSON.parse(draft.body).occurrences.length, 5);
    assert.equal(JSON.parse(draft.body).summary, undefined);

    const sameOrigin = { 'sec-fetch-site': 'same-origin', host: 'localhost', origin: 'http://localhost' };
    const sync = await callHttp('POST', '/dsh-cn-workday-schedule/sync', sameOrigin, {});
    assert.equal(sync.status, 200);

    const blocked = await callHttp(
      'POST',
      '/dsh-cn-workday-schedule/sync',
      { 'sec-fetch-site': 'cross-site', host: '127.0.0.1:55038', origin: 'https://evil.example' },
      {},
    );
    assert.equal(blocked.status, 403);

    connection = {
      requestRejection(req) {
        assert.equal(this, connection);
        return req.method === 'GET' ? 401 : 403;
      },
    };
    const deniedRead = await callHttp('GET', '/dsh-cn-workday-schedule/status');
    assert.equal(deniedRead.status, 401);
    assert.doesNotMatch(deniedRead.body, /schedule-weekly-1/);
    const deniedWrite = await callHttp(
      'POST',
      '/dsh-cn-workday-schedule/settings',
      sameOrigin,
      { autoFetchHolidays: true },
    );
    assert.equal(deniedWrite.status, 403);
    assert.equal((await env.service.getStatus()).autoFetchHolidays, false);

    connection = { requestRejection() { throw new Error('connection unavailable'); } };
    const errored = await callHttp('GET', '/dsh-cn-workday-schedule/status');
    assert.equal(errored.status, 503);
    connection = { requestRejection: () => 200 };
    assert.equal((await callHttp('GET', '/dsh-cn-workday-schedule/status')).status, 503);
    connection = undefined;
    const unavailable = await callHttp('POST', '/dsh-cn-workday-schedule/sync', sameOrigin, {});
    assert.equal(unavailable.status, 503);
  } finally {
    env.cleanup();
  }
});
