import {
  ChinaWorkdayCalendar,
  DEFAULT_TIME,
  DEFAULT_TIME_ZONE,
  RULE_MODES,
  RULE_MODE_LABELS,
  assertValidTimeZone,
  parseDateParts,
  parseTimeHHMM,
  resolveLocalDateTimeMs,
} from './calendar.js';

export function readVolatile(value, fallback) {
  if (value && typeof value === 'object' && typeof value.get === 'function') {
    const v = value.get();
    return v === undefined ? fallback : v;
  }
  return value === undefined ? fallback : value;
}

export function normalizeRule(input = {}) {
  const mode = input.mode ?? 'workweek_last_day';
  if (!RULE_MODES.includes(mode)) {
    throw new Error(`Unsupported mode "${mode}". Allowed: ${RULE_MODES.join(', ')}`);
  }
  const { normalized: time } = parseTimeHHMM(input.time ?? DEFAULT_TIME);
  const timeZone = assertValidTimeZone(input.timeZone ?? input.time_zone ?? DEFAULT_TIME_ZONE);
  const enabled = input.enabled === undefined ? true : Boolean(input.enabled);
  return { mode, time, timeZone, enabled };
}

function normalizeRRuleText(text) {
  return String(text ?? '')
    .replace(/\r\n/g, '\n')
    .trim();
}

/**
 * Host-side coordinator for Chinese statutory workday scheduling.
 * Shared single source of truth for the Web UI HTTP API and the Agent tool.
 */
export class CnWorkdayScheduleService {
  constructor(options = {}) {
    this.calendar = options.calendar ?? new ChinaWorkdayCalendar(options.calendarOptions);
    this.getSchedule = options.getSchedule ?? (() => null);
    this.readRules = options.readRules ?? (() => ({}));
    this.writeRules = options.writeRules ?? (async () => {});
    this.readAutoFetch = options.readAutoFetch ?? (() => true);
    this.writeAutoFetch = options.writeAutoFetch ?? (async () => {});
    this.now = options.now ?? (() => Date.now());
    this.logger = options.logger ?? {
      info() {},
      warn() {},
      error() {},
    };

    /** @type {Promise<void>} */
    this.queue = Promise.resolve();
    /** @type {Set<number>} */
    this.attemptedAutoFetchYears = new Set();
    /** @type {Map<string, object>} */
    this.lastSyncByTask = new Map();
    this.lastGlobalSyncAt = null;
  }

  serialize(fn) {
    const run = this.queue.then(fn, fn);
    this.queue = run.then(() => undefined, () => undefined);
    return run;
  }

  getRulesMap() {
    const raw = this.readRules();
    const out = {};
    if (!raw || typeof raw !== 'object') return out;
    for (const [taskId, rule] of Object.entries(raw)) {
      if (!taskId || !rule || typeof rule !== 'object') continue;
      try {
        out[taskId] = normalizeRule(rule);
      } catch {
        // Ignore malformed legacy entry rather than breaking all rules.
      }
    }
    return out;
  }

  async ensureCalendarFreshFor(years) {
    if (!this.readAutoFetch()) return [];
    const results = [];
    for (const year of years) {
      if (this.attemptedAutoFetchYears.has(year)) continue;
      const loaded = this.calendar.loadYear(year);
      if (!loaded.source.startsWith('fallback:')) continue;
      this.attemptedAutoFetchYears.add(year);
      const res = await this.calendar.fetchYear(year);
      results.push(res);
      if (!res.ok) {
        this.logger.warn(`cn-workday-schedule: auto-fetch holidays for ${year} failed: ${res.error}`);
      }
    }
    return results;
  }

  async getStatus({ date = null } = {}) {
    const nowMs = this.now();
    const summary = this.calendar.getWorkweekSummary(date, nowMs, DEFAULT_TIME_ZONE);
    const rules = this.getRulesMap();
    const schedule = this.getSchedule();

    let catalog = [];
    let scheduleAvailable = false;
    if (schedule && typeof schedule.catalog === 'function') {
      scheduleAvailable = true;
      try {
        catalog = await schedule.catalog();
      } catch (err) {
        this.logger.warn(`cn-workday-schedule: failed to read schedule catalog: ${String(err)}`);
      }
    }

    const catalogById = new Map(catalog.map(entry => [String(entry.id), entry]));
    const tasks = catalog.map(entry => {
      const id = String(entry.id);
      const rule = rules[id] ?? null;
      let upcoming = [];
      if (rule) {
        try {
          upcoming = this.calendar.previewOccurrences(rule, nowMs, 5);
        } catch {
          upcoming = [];
        }
      }
      return {
        id,
        title: entry.title,
        status: entry.status,
        kind: entry.kind,
        scheduledAt: entry.scheduledAt,
        rrule: entry.kind === 'rrule' ? entry.rrule : null,
        updatedAt: entry.updatedAt ?? null,
        lastDelivery: entry.lastDelivery ?? null,
        targetKind: entry.target?.kind ?? null,
        binding: rule,
        upcoming,
        lastSync: this.lastSyncByTask.get(id) ?? null,
      };
    });

    const orphanedBindings = Object.entries(rules)
      .filter(([id]) => !catalogById.has(id))
      .map(([taskId, rule]) => ({ taskId, rule }));

    return {
      ok: true,
      scheduleAvailable,
      autoFetchHolidays: Boolean(this.readAutoFetch()),
      modes: RULE_MODES.map(id => ({ id, label: RULE_MODE_LABELS[id] })),
      summary,
      tasks,
      orphanedBindings,
      lastGlobalSyncAt: this.lastGlobalSyncAt,
    };
  }

  preview({ mode = 'workweek_last_day', time = DEFAULT_TIME, timeZone = DEFAULT_TIME_ZONE, date = null, count = 6 } = {}) {
    const rule = normalizeRule({ mode, time, timeZone, enabled: true });
    let fromMs = this.now();
    if (date) {
      parseDateParts(date);
      // Anchor at 00:00:00 of the requested date in the target timeZone so the date itself can match.
      fromMs = resolveLocalDateTimeMs(date, '00:00', rule.timeZone) - 1000;
    }
    const occurrences = this.calendar.previewOccurrences(rule, fromMs, count);
    const summary = this.calendar.getWorkweekSummary(date, this.now(), rule.timeZone);
    return {
      ok: true,
      rule,
      modeLabel: RULE_MODE_LABELS[rule.mode],
      summary,
      occurrences,
    };
  }

  async bindTask(taskId, ruleInput) {
    const id = String(taskId ?? '').trim();
    if (!id) throw new Error('taskId is required.');
    const rule = normalizeRule(ruleInput);

    return this.serialize(async () => {
      const schedule = this.getSchedule();
      if (!schedule || typeof schedule.view !== 'function') {
        throw new Error('DSH schedule service is unavailable in this host.');
      }
      const existing = await schedule.view({ id });
      if (!existing || 'code' in existing) {
        return { ok: false, code: 'schedule_not_found', taskId: id, error: `Scheduled task "${id}" not found.` };
      }

      const nextRules = { ...this.getRulesMap(), [id]: rule };
      await this.writeRules(nextRules);

      let syncResult = null;
      if (rule.enabled) {
        syncResult = await this.reconcileTaskUnlocked(id, rule, { forceAlign: false });
      } else {
        syncResult = { taskId: id, action: 'skipped', reason: 'Rule disabled' };
        this.lastSyncByTask.set(id, { ...syncResult, at: new Date(this.now()).toISOString() });
      }

      return {
        ok: true,
        taskId: id,
        rule,
        sync: syncResult,
        upcoming: this.calendar.previewOccurrences(rule, this.now(), 5),
      };
    });
  }

  async unbindTask(taskId) {
    const id = String(taskId ?? '').trim();
    if (!id) throw new Error('taskId is required.');

    return this.serialize(async () => {
      const current = this.getRulesMap();
      const existed = Object.hasOwn(current, id);
      if (existed) {
        const nextRules = { ...current };
        delete nextRules[id];
        await this.writeRules(nextRules);
      }
      this.lastSyncByTask.delete(id);
      return { ok: true, taskId: id, removed: existed };
    });
  }

  async setAutoFetchHolidays(enabled) {
    const value = Boolean(enabled);
    return this.serialize(async () => {
      await this.writeAutoFetch(value);
      return { ok: true, autoFetchHolidays: value };
    });
  }

  async refreshHolidays(years = []) {
    return this.serialize(async () => {
      const nowYear = parseDateParts(
        this.calendar.getWorkweekSummary(null, this.now(), DEFAULT_TIME_ZONE).today,
      ).year;
      const targetYears = Array.isArray(years) && years.length > 0
        ? [...new Set(years.map(Number).filter(y => Number.isInteger(y) && y >= 2000 && y <= 2100))]
        : [nowYear, nowYear + 1];

      const results = [];
      for (const year of targetYears) {
        this.attemptedAutoFetchYears.delete(year);
        results.push(await this.calendar.fetchYear(year));
      }
      const sync = await this.reconcileAllUnlocked('holiday_refresh');
      return { ok: true, results, sync };
    });
  }

  async syncNow(reason = 'manual') {
    return this.serialize(() => this.reconcileAllUnlocked(reason));
  }

  async reconcileAllUnlocked(reason = 'auto') {
    const rules = this.getRulesMap();
    const taskIds = Object.keys(rules);
    const items = [];
    for (const taskId of taskIds) {
      const res = await this.reconcileTaskUnlocked(taskId, rules[taskId], { forceAlign: false });
      items.push(res);
    }
    this.lastGlobalSyncAt = new Date(this.now()).toISOString();
    return { ok: true, reason, syncedAt: this.lastGlobalSyncAt, items };
  }

  async reconcileTaskUnlocked(taskId, rule, { forceAlign = false } = {}) {
    const schedule = this.getSchedule();
    if (!schedule || typeof schedule.view !== 'function' || typeof schedule.edit !== 'function') {
      const res = { taskId, action: 'error', error: 'Schedule service unavailable' };
      this.lastSyncByTask.set(taskId, { ...res, at: new Date(this.now()).toISOString() });
      return res;
    }

    if (!rule.enabled) {
      const res = { taskId, action: 'skipped', reason: 'Rule disabled' };
      this.lastSyncByTask.set(taskId, { ...res, at: new Date(this.now()).toISOString() });
      return res;
    }

    const nowMs = this.now();
    const baseYear = parseDateParts(
      this.calendar.getWorkweekSummary(null, nowMs, rule.timeZone).today,
    ).year;
    await this.ensureCalendarFreshFor([baseYear, baseYear + 1]);

    for (let attempt = 0; attempt < 2; attempt++) {
      const task = await schedule.view({ id: taskId });
      if (!task || 'code' in task) {
        const res = { taskId, action: 'missing', reason: 'Task not found in DSH schedule' };
        this.lastSyncByTask.set(taskId, { ...res, at: new Date(this.now()).toISOString() });
        return res;
      }

      // Respect manual pause unless the user explicitly binds/re-enables this rule right now.
      if (task.status === 'paused' && !forceAlign) {
        const res = { taskId, action: 'skipped', reason: 'Task is paused' };
        this.lastSyncByTask.set(taskId, { ...res, at: new Date(this.now()).toISOString() });
        return res;
      }

      let anchorMs = nowMs;
      if (task.lastDelivery?.scheduledAt) {
        const deliveredScheduledMs = Date.parse(task.lastDelivery.scheduledAt);
        if (Number.isFinite(deliveredScheduledMs)) {
          anchorMs = Math.max(anchorMs, deliveredScheduledMs + 1000);
        }
      }

      const next = this.calendar.nextOccurrence(rule, anchorMs);
      const alreadyAligned = (
        task.status === 'active'
        && task.kind === 'rrule'
        && normalizeRRuleText(task.rrule) === normalizeRRuleText(next.rrule)
      );

      if (alreadyAligned) {
        const res = {
          taskId,
          action: 'noop',
          scheduledAt: task.scheduledAt,
          nextDate: next.date,
          nextTime: next.time,
          annotation: next.annotation,
        };
        this.lastSyncByTask.set(taskId, { ...res, at: new Date(this.now()).toISOString() });
        return res;
      }

      const editReq = {
        id: taskId,
        action: 'update',
        patch: {
          active: true,
          timing: { kind: 'rrule', rrule: next.rrule },
        },
        ...(task.updatedAt ? { expectedUpdatedAt: task.updatedAt } : {}),
      };

      const edited = await schedule.edit(editReq);
      if (edited && 'code' in edited && edited.code === 'schedule_conflict' && attempt === 0) {
        continue;
      }
      if (!edited || 'code' in edited) {
        const res = {
          taskId,
          action: 'error',
          error: edited?.code ?? 'edit_failed',
        };
        this.lastSyncByTask.set(taskId, { ...res, at: new Date(this.now()).toISOString() });
        return res;
      }

      const res = {
        taskId,
        action: task.status === 'ended' ? 'advanced' : 'aligned',
        previousStatus: task.status,
        scheduledAt: edited.scheduledAt,
        nextDate: next.date,
        nextTime: next.time,
        rrule: next.rrule,
        annotation: next.annotation,
        workweek: next.workweek ?? null,
      };
      this.logger.info(
        `cn-workday-schedule: ${res.action} task ${taskId} (${task.title}) -> ${next.date} ${next.time} ${next.timeZone}`,
      );
      this.lastSyncByTask.set(taskId, { ...res, at: new Date(this.now()).toISOString() });
      return res;
    }

    const fallbackErr = { taskId, action: 'error', error: 'schedule_conflict' };
    this.lastSyncByTask.set(taskId, { ...fallbackErr, at: new Date(this.now()).toISOString() });
    return fallbackErr;
  }
}
