import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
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

test('HTTP host handler authorizes reads and writes before handling requests', async () => {
  const env = createMockEnv(resolveLocalDateTimeMs('2026-11-30', '11:00'));
  try {
    let connection = { requestRejection: () => undefined };
    const handler = createHostHandler(env.service, () => connection);

    const callHttp = (method, url, headers = {}, body = null) =>
      new Promise(resolve => {
        const req = new EventEmitter();
        req.method = method;
        req.url = url;
        req.headers = headers;
        req.destroy = () => {};
        const res = {
          status: 0,
          headers: {},
          body: '',
          writeHead(code, h) {
            this.status = code;
            this.headers = h;
          },
          end(chunk) {
            this.body = chunk ? String(chunk) : '';
            resolve(this);
          },
        };
        handler(req, res);
        process.nextTick(() => {
          if (body !== null) req.emit('data', Buffer.from(JSON.stringify(body)));
          req.emit('end');
        });
      });

    const st = await callHttp('GET', '/dsh-cn-workday-schedule/status');
    assert.equal(st.status, 200);
    const parsedSt = JSON.parse(st.body);
    assert.equal(parsedSt.ok, true);
    assert.equal(parsedSt.tasks.length, 1);

    const preview = await callHttp('GET', '/dsh-cn-workday-schedule/preview');
    assert.equal(preview.status, 200);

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
    connection = undefined;
    const unavailable = await callHttp('POST', '/dsh-cn-workday-schedule/sync', sameOrigin, {});
    assert.equal(unavailable.status, 503);
  } finally {
    env.cleanup();
  }
});
