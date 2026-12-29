import { randomUUID } from 'node:crypto';
import {
  ChinaWorkdayCalendar,
  DEFAULT_TIME,
  DEFAULT_TIME_ZONE,
  RULE_MODES,
  RULE_MODE_LABELS,
  assertValidTimeZone,
  localPartsInZone,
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

// Enabled/disabled bindings with the same local rule share the same dates.
const ruleKey = rule => JSON.stringify([rule.mode, rule.time, rule.timeZone]);

// DSH's catalog builds and sorts the entire task list. A few direct lookups
// are cheaper when only a small number of tasks are managed by this plugin.
const CATALOG_MIN_BINDINGS = 4;
const HOLIDAY_FETCH_LIMIT = 2;

function canCheckFromCatalog(entry) {
  if (entry.status !== 'active' || entry.kind !== 'rrule' || !entry.rrule || !entry.scheduledAt) return false;
  if (Object.hasOwn(entry, 'lastDelivery')) return true;
  // DSH omits lastDelivery on never-delivered tasks. Only accept its full
  // schedule entry shape here. A projected/partial row still needs view().
  return typeof entry.id === 'string' && typeof entry.title === 'string' && typeof entry.prompt === 'string'
    && Array.isArray(entry.involvedSessionIds)
    && ['session', 'new_once', 'new'].includes(entry.target?.kind);
}

function panelOccurrence({ date, time, weekday, weekdayZh, annotation, workweek }) {
  return {
    date, time, weekday, weekdayZh, annotation,
    ...(workweek ? { workweek: { start: workweek.start, end: workweek.end } } : {}),
  };
}

function copyOccurrence(occurrence) {
  // Occurrences contain primitive fields and one optional, flat date range.
  const copy = { ...occurrence };
  if (occurrence.workweek) copy.workweek = { ...occurrence.workweek };
  return copy;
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
    this.queuedAutoSync = null;
    /** @type {Set<number>} */
    this.attemptedAutoFetchYears = new Set();
    this.pendingHolidayYears = new Map();
    this.holidayWaiters = [];
    /** @type {Map<string, object>} */
    this.lastSyncByTask = new Map();
    this.lastGlobalSyncAt = null;
    this.instanceId = randomUUID();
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

  fetchHolidayYear(year, automatic = false) {
    const pending = this.pendingHolidayYears.get(year);
    if (pending) return pending;
    // Register queued years too, so an overlapping refresh always joins
    // the original request. Release one slot per completed download.
    const ready = this.pendingHolidayYears.size < HOLIDAY_FETCH_LIMIT
      ? Promise.resolve() : new Promise(resolve => this.holidayWaiters.push(resolve));
    const request = ready.then(() => this.calendar.fetchYear(year))
      .catch(error => ({ year, ok: false, error: String(error?.message ?? error) }))
      .then(result => {
        if (automatic && !result.ok) {
          this.logger.warn(`cn-workday-schedule: auto-fetch holidays for ${year} failed: ${result.error}`);
        }
        return result;
      })
      .finally(() => {
        this.pendingHolidayYears.delete(year);
        this.holidayWaiters.shift()?.();
      });
    this.pendingHolidayYears.set(year, request);
    return request;
  }

  checkHolidayYear(year, checkedYears, autoFetch) {
    // Disabling auto-fetch stops new requests. An existing one may still
    // replace the calendar, so a dependent write must join it.
    if (!autoFetch || checkedYears.has(year)) return this.pendingHolidayYears.get(year);
    checkedYears.add(year);
    if (this.attemptedAutoFetchYears.has(year)) return this.pendingHolidayYears.get(year);
    if (!this.calendar.loadYear(year).source.startsWith('fallback:')) return;
    this.attemptedAutoFetchYears.add(year);
    return this.fetchHolidayYear(year, true);
  }

  async getStatus({ date = null, panel = false, waitForCalendar = false } = {}) {
    if (panel && waitForCalendar && this.pendingHolidayYears.size) {
      await Promise.all(this.pendingHolidayYears.values());
    }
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

    // Take one time/calendar snapshot after the asynchronous catalog read.
    const nowMs = this.now();
    const summary = this.calendar.getWorkweekSummary(date, nowMs, DEFAULT_TIME_ZONE);
    const rules = this.getRulesMap();
    const catalogIds = new Set();
    // All previews here share the same anchor and calendar snapshot. Never
    // reuse them across requests, since a trigger or holiday update can intervene.
    const previews = new Map();
    const panelPreviews = [];
    const tasks = catalog.map(entry => {
      const id = String(entry.id);
      catalogIds.add(id);
      const rule = rules[id] ?? null;
      let upcoming = [];
      let previewIndex = null;
      if (rule) {
        const key = ruleKey(rule);
        if (previews.has(key)) {
          if (panel) previewIndex = previews.get(key);
          else upcoming = previews.get(key).map(copyOccurrence);
        } else {
          try {
            upcoming = this.calendar.previewOccurrences(rule, nowMs, 5);
          } catch {
            upcoming = [];
          }
          if (panel) {
            previewIndex = panelPreviews.length;
            panelPreviews.push(upcoming.map(panelOccurrence));
          }
          previews.set(key, panel ? previewIndex : upcoming);
        }
      }
      const lastSync = this.lastSyncByTask.get(id);
      const task = {
        id,
        title: entry.title,
        status: entry.status,
        scheduledAt: entry.scheduledAt,
        binding: rule,
      };
      if (panel) {
        return {
          ...task, previewIndex,
          lastSync: lastSync ? { action: lastSync.action, error: lastSync.error, reason: lastSync.reason } : null,
        };
      }
      return {
        ...task,
        kind: entry.kind,
        rrule: entry.kind === 'rrule' ? entry.rrule : null,
        updatedAt: entry.updatedAt ?? null,
        lastDelivery: entry.lastDelivery ?? null,
        targetKind: entry.target?.kind ?? null,
        upcoming,
        lastSync: lastSync ?? null,
      };
    });

    const orphanedBindings = Object.entries(rules)
      .filter(([id]) => !catalogIds.has(id))
      .map(([taskId, rule]) => ({ taskId, rule }));

    return {
      ok: true,
      scheduleAvailable,
      autoFetchHolidays: Boolean(this.readAutoFetch()),
      modes: RULE_MODES.map(id => ({ id, label: RULE_MODE_LABELS[id] })),
      summary,
      tasks,
      ...(panel ? {
        previews: panelPreviews,
        ...(this.pendingHolidayYears.size ? { calendarPending: true } : {}),
        previewVersion: `${this.instanceId}:${this.calendar.revision}:${Math.floor(nowMs / 60000)}`,
      } : {}),
      orphanedBindings,
      lastGlobalSyncAt: this.lastGlobalSyncAt,
    };
  }

  preview({ mode = 'workweek_last_day', time = DEFAULT_TIME, timeZone = DEFAULT_TIME_ZONE, date = null, count = 6, panel = false } = {}) {
    const rule = normalizeRule({ mode, time, timeZone, enabled: true });
    let fromMs = this.now();
    if (date) {
      parseDateParts(date);
      // Anchor at 00:00:00 of the requested date in the target timeZone so the date itself can match.
      fromMs = resolveLocalDateTimeMs(date, '00:00', rule.timeZone) - 1000;
    }
    const occurrences = this.calendar.previewOccurrences(rule, fromMs, count);
    if (panel) return { ok: true, occurrences: occurrences.map(panelOccurrence) };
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
      const nowYear = localPartsInZone(this.now(), DEFAULT_TIME_ZONE).year;
      const targetYears = Array.isArray(years) && years.length > 0
        ? [...new Set(years.map(Number).filter(y => Number.isInteger(y) && y >= 2000 && y <= 2100))]
        : [nowYear, nowYear + 1];

      for (const year of targetYears) this.attemptedAutoFetchYears.delete(year);
      const results = await Promise.all(targetYears.map(year => this.fetchHolidayYear(year)));
      // Even a failed manual fetch has already tried both providers this pass.
      const sync = await this.reconcileAllUnlocked('holiday_refresh', new Set(targetYears));
      return { ok: true, results, sync };
    });
  }

  async syncNow(reason = 'manual') {
    return this.serialize(() => this.reconcileAllUnlocked(reason));
  }

  // Coalesce notifications only while waiting for the serialized writer. A
  // change during a running pass still needs one follow-up pass.
  requestAutoSync(reason) {
    if (!this.queuedAutoSync) {
      this.queuedAutoSync = this.serialize(() => {
        this.queuedAutoSync = null;
        return this.reconcileAllUnlocked(reason);
      });
    }
    return this.queuedAutoSync;
  }

  async reconcileAllUnlocked(reason = 'auto', checkedYears = new Set()) {
    const rules = this.getRulesMap();
    const taskIds = Object.keys(rules);
    const pass = { checkedYears, yearsByZone: new Map(), nextByRule: new Map(), candidates: new Map(), allowPrefetch: true };
    // Use one catalog read to confirm already-aligned tasks. A partial row,
    // paused task or potential edit always goes through the authoritative view.
    const schedule = taskIds.filter(id => rules[id].enabled).length >= CATALOG_MIN_BINDINGS ? this.getSchedule() : null;
    if (typeof schedule?.catalog === 'function') {
      try {
        for (const entry of await schedule.catalog()) {
          const id = String(entry.id);
          if (rules[id]?.enabled && canCheckFromCatalog(entry)) {
            pass.candidates.set(id, entry);
          }
        }
      } catch {
        pass.candidates.clear(); // Older hosts may only support view().
      }
    }
    const items = [];
    for (const taskId of taskIds) {
      const res = await this.reconcileTaskUnlocked(taskId, rules[taskId], pass);
      items.push(res);
    }
    this.lastGlobalSyncAt = new Date(this.now()).toISOString();
    return { ok: true, reason, syncedAt: this.lastGlobalSyncAt, items };
  }

  async reconcileTaskUnlocked(taskId, rule, {
    forceAlign = false, checkedYears = new Set(), yearsByZone, nextByRule, candidates, allowPrefetch = false,
  } = {}) {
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

    const key = ruleKey(rule);
    let candidate = candidates?.get(taskId);
    let retried = false;
    const recheckAfterFetch = () => {
      // The user may have paused a task or a trigger may have fired.
      candidate = null;
      candidates?.clear();
      nextByRule?.clear();
    };
    while (true) {
      const task = candidate ?? await schedule.view({ id: taskId });
      if (!task || 'code' in task) {
        const res = { taskId, action: 'missing', reason: 'Task not found in DSH schedule' };
        this.lastSyncByTask.set(taskId, { ...res, at: new Date(this.now()).toISOString() });
        return res;
      }

      // A disabled, missing or manually paused task needs no holiday download.
      if (task.status === 'paused' && !forceAlign) {
        const res = { taskId, action: 'skipped', reason: 'Task is paused' };
        this.lastSyncByTask.set(taskId, { ...res, at: new Date(this.now()).toISOString() });
        return res;
      }

      let year, nextYearFetch;
      const autoFetch = this.readAutoFetch();
      if (autoFetch || this.pendingHolidayYears.size) {
        // Only the year lookup shares an ICU conversion within a second.
        // The actual trigger comparison below always uses precise milliseconds.
        const nowMs = this.now();
        const second = Math.floor(nowMs / 1000);
        const known = yearsByZone?.get(rule.timeZone);
        year = known?.second === second ? known.year : localPartsInZone(nowMs, rule.timeZone).year;
        if (known?.second !== second) yearsByZone?.set(rule.timeZone, { second, year });
        const currentFetch = this.checkHolidayYear(year, checkedYears, autoFetch);
        nextYearFetch = this.checkHolidayYear(year + 1, checkedYears, autoFetch);
        if (currentFetch) {
          await Promise.all([currentFetch, nextYearFetch]);
          recheckAfterFetch();
          continue;
        }
      }

      // Re-read the clock after every await, including a conflict retry.
      let anchorMs = this.now();
      if (task.lastDelivery?.scheduledAt) {
        const deliveredScheduledMs = Date.parse(task.lastDelivery.scheduledAt);
        if (Number.isFinite(deliveredScheduledMs)) {
          anchorMs = Math.max(anchorMs, deliveredScheduledMs + 1000);
        }
      }

      const cached = nextByRule?.get(key);
      let next;
      if (cached && cached.revision === this.calendar.revision
        && cached.anchorMs <= anchorMs && anchorMs < cached.next.epochMs) {
        next = cached.next;
      } else {
        next = this.calendar.nextOccurrence(rule, anchorMs);
        nextByRule?.set(key, { anchorMs, next, revision: this.calendar.revision });
      }
      const alreadyAligned = (
        task.status === 'active'
        && task.kind === 'rrule'
        && (task.rrule === next.rrule || normalizeRRuleText(task.rrule) === normalizeRRuleText(next.rrule))
      );

      const confirmed = alreadyAligned && (task.scheduledAt === next.isoUtc || Date.parse(task.scheduledAt) === next.epochMs);
      // Inside the early-delivery guard, confirm an omitted delivery field
      // against the live task even if the catalog otherwise looks complete.
      if (candidate && (!confirmed
        || (next.epochMs - anchorMs <= 1000 && !Object.hasOwn(candidate, 'lastDelivery')))) {
        candidate = null;
        continue;
      }
      // A confirmed no-op well inside this year need not hold the writer
      // queue for next year's data. A workweek can inspect the following
      // Monday. Always wait for the final week, binding previews and writes.
      if (nextYearFetch && (!allowPrefetch || !confirmed
        || (next.workweek?.end ?? next.date) >= `${year}-12-25`)) {
        await nextYearFetch;
        recheckAfterFetch();
        continue;
      }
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
      if (edited?.code === 'schedule_conflict' && !retried) {
        retried = true;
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
        workweek: next.workweek ? { ...next.workweek } : null,
      };
      this.logger.info(
        `cn-workday-schedule: ${res.action} task ${taskId} (${task.title}) -> ${next.date} ${next.time} ${next.timeZone}`,
      );
      this.lastSyncByTask.set(taskId, { ...res, at: new Date(this.now()).toISOString() });
      return res;
    }
  }
}
