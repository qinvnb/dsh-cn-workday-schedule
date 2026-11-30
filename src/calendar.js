import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const DEFAULT_TIME_ZONE = 'Asia/Shanghai';
export const DEFAULT_TIME = '19:00';

export const RULE_MODES = Object.freeze([
  'workweek_last_day',
  'workweek_first_day',
  'every_workday',
  'month_last_workday',
]);

export const RULE_MODE_LABELS = Object.freeze({
  workweek_last_day: '每个工作周最后一天',
  workweek_first_day: '每个工作周第一天',
  every_workday: '每个法定工作日',
  month_last_workday: '每月最后一个法定工作日',
});

const WEEKDAY_EN = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const WEEKDAY_ZH = ['周一', '周二', '周三', '周四', '周五', '周六', '周日'];

const HOLIDAY_URLS = [
  year => `https://raw.githubusercontent.com/NateScarlet/holiday-cn/master/${year}.json`,
  year => `https://gh-proxy.com/https://raw.githubusercontent.com/NateScarlet/holiday-cn/master/${year}.json`,
];

const DEFAULT_BUNDLED_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../data');

export function defaultHolidayCacheDir() {
  const dshHome = process.env.DSH_HOME || path.join(homedir(), '.dsh');
  return path.join(dshHome, 'plugins', 'dsh-cn-workday-schedule', 'holidays');
}

/** Parse YYYY-MM-DD into numeric parts, throwing on invalid calendar date. */
export function parseDateParts(dateStr) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateStr ?? '').trim());
  if (!m) throw new Error(`Invalid ISO date: ${dateStr}`);
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  const check = new Date(Date.UTC(year, month - 1, day, 12, 0, 0));
  if (
    check.getUTCFullYear() !== year
    || check.getUTCMonth() + 1 !== month
    || check.getUTCDate() !== day
  ) {
    throw new Error(`Invalid calendar date: ${dateStr}`);
  }
  return { year, month, day };
}

export function formatDateParts(year, month, day) {
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export function addDays(dateStr, deltaDays) {
  const { year, month, day } = parseDateParts(dateStr);
  const dt = new Date(Date.UTC(year, month - 1, day + deltaDays, 12, 0, 0));
  return formatDateParts(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
}

/** Monday = 0 ... Sunday = 6 (matches Python datetime.date.weekday()). */
export function weekdayIndex(dateStr) {
  const { year, month, day } = parseDateParts(dateStr);
  const dow = new Date(Date.UTC(year, month - 1, day, 12, 0, 0)).getUTCDay(); // 0=Sun..6=Sat
  return (dow + 6) % 7;
}

export function daysInMonth(year, month) {
  return new Date(Date.UTC(year, month, 0, 12, 0, 0)).getUTCDate();
}

export function parseTimeHHMM(timeStr) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(timeStr ?? '').trim());
  if (!m) throw new Error(`Invalid HH:mm time: ${timeStr}`);
  const hour = Number(m[1]);
  const minute = Number(m[2]);
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59) {
    throw new Error(`Time out of range: ${timeStr}`);
  }
  return {
    hour,
    minute,
    normalized: `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`,
  };
}

export function assertValidTimeZone(timeZone) {
  const tz = String(timeZone ?? '').trim();
  if (!tz) throw new Error('timeZone must be a non-empty IANA time zone.');
  // Throws RangeError if invalid.
  new Intl.DateTimeFormat('en-US', { timeZone: tz }).format(0);
  return tz;
}

/** Extract local calendar & wall-clock components for epochMs in the given IANA timezone. */
export function localPartsInZone(epochMs, timeZone = DEFAULT_TIME_ZONE) {
  const fmt = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  });
  const parts = fmt.formatToParts(epochMs);
  const get = type => Number(parts.find(p => p.type === type)?.value ?? 0);
  const year = get('year');
  const month = get('month');
  const day = get('day');
  const hour = get('hour');
  const minute = get('minute');
  const second = get('second');
  return {
    year,
    month,
    day,
    hour,
    minute,
    second,
    date: formatDateParts(year, month, day),
    time: `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`,
  };
}

/** Resolve local (dateStr, HH:mm) in an IANA timeZone to UTC epoch milliseconds. */
export function resolveLocalDateTimeMs(dateStr, timeStr, timeZone = DEFAULT_TIME_ZONE) {
  const { year, month, day } = parseDateParts(dateStr);
  const { hour, minute } = parseTimeHHMM(timeStr);
  const targetAsUtc = Date.UTC(year, month - 1, day, hour, minute, 0, 0);
  let guess = targetAsUtc;
  for (let i = 0; i < 4; i++) {
    const p = localPartsInZone(guess, timeZone);
    const actualAsUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second, 0);
    const diff = targetAsUtc - actualAsUtc;
    if (diff === 0) break;
    guess += diff;
  }
  return guess;
}

export function formatCnDateRange(startDate, endDate) {
  const s = parseDateParts(startDate);
  const e = parseDateParts(endDate);
  if (s.year === e.year) {
    return `${s.year} 年 ${s.month} 月 ${s.day} 日至 ${e.month} 月 ${e.day} 日`;
  }
  return `${s.year} 年 ${s.month} 月 ${s.day} 日至 ${e.year} 年 ${e.month} 月 ${e.day} 日`;
}

export function formatOneShotRRule(dateStr, timeStr = DEFAULT_TIME, timeZone = DEFAULT_TIME_ZONE) {
  const { year, month, day } = parseDateParts(dateStr);
  const { hour, minute } = parseTimeHHMM(timeStr);
  const tz = assertValidTimeZone(timeZone);
  const ymd = `${String(year).padStart(4, '0')}${String(month).padStart(2, '0')}${String(day).padStart(2, '0')}`;
  const hms = `${String(hour).padStart(2, '0')}${String(minute).padStart(2, '0')}00`;
  return `DTSTART;TZID=${tz}:${ymd}T${hms}\nRRULE:FREQ=DAILY;COUNT=1`;
}

function parseHolidayPayload(raw) {
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.days)) return null;
  const overrides = new Map();
  for (const item of raw.days) {
    if (!item || typeof item.date !== 'string') continue;
    try {
      parseDateParts(item.date);
    } catch {
      continue;
    }
    overrides.set(item.date, {
      isOffDay: Boolean(item.isOffDay),
      name: typeof item.name === 'string' ? item.name : '',
    });
  }
  return {
    year: Number(raw.year) || undefined,
    papers: Array.isArray(raw.papers) ? raw.papers.filter(x => typeof x === 'string') : [],
    overrides,
  };
}

/**
 * Chinese statutory workday & workweek calendar engine.
 * Holds bundled + locally cached holiday-cn year tables and can refresh years online.
 */
export class ChinaWorkdayCalendar {
  constructor(options = {}) {
    this.bundledDir = options.bundledDir ?? DEFAULT_BUNDLED_DIR;
    this.cacheDir = options.cacheDir ?? defaultHolidayCacheDir();
    this.fetchImpl = options.fetchImpl ?? globalThis.fetch?.bind(globalThis);
    /** @type {Map<number, { overrides: Map<string, {isOffDay: boolean, name: string}>, source: string, papers: string[] }>} */
    this.yearCache = new Map();
  }

  clearMemoryCache() {
    this.yearCache.clear();
  }

  loadYear(year) {
    const y = Number(year);
    if (this.yearCache.has(y)) return this.yearCache.get(y);

    const candidates = [
      { file: path.join(this.cacheDir, `cn_holidays_${y}.json`), prefix: 'cache' },
      { file: path.join(this.bundledDir, `cn_holidays_${y}.json`), prefix: 'bundled' },
    ];
    for (const { file, prefix } of candidates) {
      if (!existsSync(file)) continue;
      try {
        const parsed = parseHolidayPayload(JSON.parse(readFileSync(file, 'utf8')));
        if (parsed && parsed.overrides.size > 0) {
          const entry = {
            overrides: parsed.overrides,
            papers: parsed.papers,
            source: `${prefix}:cn_holidays_${y}.json`,
          };
          this.yearCache.set(y, entry);
          return entry;
        }
      } catch {
        // Ignore malformed cache file and fall through to next candidate.
      }
    }

    const fallback = {
      overrides: new Map(),
      papers: [],
      source: 'fallback:mon-fri',
    };
    this.yearCache.set(y, fallback);
    return fallback;
  }

  async fetchYear(year, { timeoutMs = 8000 } = {}) {
    const y = Number(year);
    if (!Number.isInteger(y) || y < 2000 || y > 2100) {
      return { year: y, ok: false, error: `Unsupported year: ${year}` };
    }
    if (typeof this.fetchImpl !== 'function') {
      return { year: y, ok: false, error: 'fetch is unavailable in this runtime' };
    }
    let lastError = 'Unknown fetch failure';
    for (const buildUrl of HOLIDAY_URLS) {
      const url = buildUrl(y);
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      try {
        const res = await this.fetchImpl(url, {
          headers: { 'user-agent': 'dsh-cn-workday-schedule/0.1.0', accept: 'application/json' },
          signal: controller.signal,
        });
        if (!res.ok) {
          lastError = `HTTP ${res.status} from ${url}`;
          continue;
        }
        const json = await res.json();
        const parsed = parseHolidayPayload(json);
        if (!parsed || parsed.overrides.size === 0) {
          lastError = `Invalid holiday payload from ${url}`;
          continue;
        }
        mkdirSync(this.cacheDir, { recursive: true });
        const target = path.join(this.cacheDir, `cn_holidays_${y}.json`);
        const tmp = `${target}.${process.pid}.${Date.now()}.tmp`;
        writeFileSync(
          tmp,
          `${JSON.stringify({ year: y, papers: parsed.papers, days: json.days }, null, 2)}\n`,
          'utf8',
        );
        renameSync(tmp, target);
        this.yearCache.delete(y);
        const loaded = this.loadYear(y);
        return {
          year: y,
          ok: true,
          source: loaded.source,
          daysCount: loaded.overrides.size,
          fetchedFrom: url,
        };
      } catch (err) {
        lastError = String(err?.message ?? err);
      } finally {
        clearTimeout(timer);
      }
    }
    return { year: y, ok: false, error: lastError };
  }

  getDayInfo(dateStr) {
    const { year } = parseDateParts(dateStr);
    const { overrides, source } = this.loadYear(year);
    const override = overrides.get(dateStr);
    const wd = weekdayIndex(dateStr);
    const isWeekend = wd >= 5;
    const workday = override ? !override.isOffDay : !isWeekend;
    let kind = 'normal_workday';
    if (!workday) {
      kind = override?.isOffDay ? 'statutory_holiday' : 'weekend';
    } else if (override && !override.isOffDay && isWeekend) {
      kind = 'makeup_workday';
    }
    return {
      date: dateStr,
      weekday: WEEKDAY_EN[wd],
      weekdayZh: WEEKDAY_ZH[wd],
      isWorkday: workday,
      isWeekend,
      isHolidayOff: Boolean(override?.isOffDay),
      isMakeupWorkday: kind === 'makeup_workday',
      holidayName: override?.name || '',
      kind,
      source,
    };
  }

  isWorkday(dateStr) {
    return this.getDayInfo(dateStr).isWorkday;
  }

  /** True for a Sunday makeup workday that flows directly into Monday (start of next workweek). */
  isNextWeekSunday(dateStr) {
    return (
      weekdayIndex(dateStr) === 6
      && this.isWorkday(dateStr)
      && this.isWorkday(addDays(dateStr, 1))
    );
  }

  /** True iff dateStr is the final workday of its Chinese statutory workweek. */
  isLastDayOfWorkweek(dateStr) {
    if (!this.isWorkday(dateStr)) return false;
    if (this.isWorkday(addDays(dateStr, 1))) return false;
    const daysToSunday = 6 - weekdayIndex(dateStr);
    for (let offset = 1; offset <= daysToSunday; offset++) {
      const later = addDays(dateStr, offset);
      if (this.isNextWeekSunday(later)) continue;
      if (this.isWorkday(later)) return false;
    }
    return true;
  }

  getWorkweekRange(endDateStr) {
    const monday = addDays(endDateStr, -weekdayIndex(endDateStr));
    const prevSunday = addDays(monday, -1);
    let start = endDateStr;
    if (this.isNextWeekSunday(prevSunday)) {
      start = prevSunday;
    } else {
      let cur = monday;
      while (cur <= endDateStr) {
        if (this.isWorkday(cur)) {
          start = cur;
          break;
        }
        cur = addDays(cur, 1);
      }
    }
    return {
      start,
      end: endDateStr,
      folderName: `${start}-to-${endDateStr}`,
      cnDateRange: formatCnDateRange(start, endDateStr),
    };
  }

  nextOrSameWorkweekLastDay(dateStr) {
    let cur = dateStr;
    for (let i = 0; i < 45; i++) {
      if (this.isLastDayOfWorkweek(cur)) return cur;
      cur = addDays(cur, 1);
    }
    throw new Error(`Could not find workweek last day on or after ${dateStr}`);
  }

  prevOrSameWorkweekLastDay(dateStr) {
    let cur = dateStr;
    for (let i = 0; i < 45; i++) {
      if (this.isLastDayOfWorkweek(cur)) return cur;
      cur = addDays(cur, -1);
    }
    throw new Error(`Could not find workweek last day on or before ${dateStr}`);
  }

  /** True iff dateStr is the first workday of its Chinese statutory workweek. */
  isFirstDayOfWorkweek(dateStr) {
    if (!this.isWorkday(dateStr)) return false;
    const end = this.nextOrSameWorkweekLastDay(dateStr);
    return this.getWorkweekRange(end).start === dateStr;
  }

  /** True iff dateStr is the final statutory workday of its calendar month. */
  isLastWorkdayOfMonth(dateStr) {
    if (!this.isWorkday(dateStr)) return false;
    const { year, month, day } = parseDateParts(dateStr);
    const lastDay = daysInMonth(year, month);
    for (let d = day + 1; d <= lastDay; d++) {
      if (this.isWorkday(formatDateParts(year, month, d))) return false;
    }
    return true;
  }

  matchesMode(dateStr, mode) {
    switch (mode) {
      case 'workweek_last_day':
        return this.isLastDayOfWorkweek(dateStr);
      case 'workweek_first_day':
        return this.isFirstDayOfWorkweek(dateStr);
      case 'every_workday':
        return this.isWorkday(dateStr);
      case 'month_last_workday':
        return this.isLastWorkdayOfMonth(dateStr);
      default:
        throw new Error(`Unsupported rule mode: ${mode}`);
    }
  }

  /**
   * Find the earliest occurrence matching (mode, time, timeZone) strictly after afterMs.
   * Returns { date, time, timeZone, epochMs, isoUtc, rrule, dayInfo, workweek? }.
   */
  nextOccurrence(rule, afterMs = Date.now()) {
    const mode = rule?.mode ?? 'workweek_last_day';
    if (!RULE_MODES.includes(mode)) throw new Error(`Unsupported rule mode: ${mode}`);
    const { normalized: time } = parseTimeHHMM(rule?.time ?? DEFAULT_TIME);
    const timeZone = assertValidTimeZone(rule?.timeZone ?? DEFAULT_TIME_ZONE);

    const anchorLocal = localPartsInZone(afterMs, timeZone);
    let cur = anchorLocal.date;
    for (let i = 0; i < 400; i++) {
      if (this.matchesMode(cur, mode)) {
        const epochMs = resolveLocalDateTimeMs(cur, time, timeZone);
        if (epochMs > afterMs) {
          const dayInfo = this.getDayInfo(cur);
          const nextDayInfo = this.getDayInfo(addDays(cur, 1));
          const annotation = dayInfo.isMakeupWorkday
            ? `${dayInfo.holidayName || '调休'}补班`
            : (mode === 'workweek_last_day' && nextDayInfo.isHolidayOff
                ? `${nextDayInfo.holidayName}放假前最后工作日`
                : '');
          const result = {
            date: cur,
            time,
            timeZone,
            epochMs,
            isoUtc: new Date(epochMs).toISOString(),
            rrule: formatOneShotRRule(cur, time, timeZone),
            weekday: dayInfo.weekday,
            weekdayZh: dayInfo.weekdayZh,
            isMakeupWorkday: dayInfo.isMakeupWorkday,
            annotation,
          };
          if (mode === 'workweek_last_day' || mode === 'workweek_first_day') {
            const end = mode === 'workweek_last_day' ? cur : this.nextOrSameWorkweekLastDay(cur);
            result.workweek = this.getWorkweekRange(end);
          }
          return result;
        }
      }
      cur = addDays(cur, 1);
    }
    throw new Error(`Could not find next occurrence for mode=${mode} after ${new Date(afterMs).toISOString()}`);
  }

  previewOccurrences(rule, fromMs = Date.now(), count = 6) {
    const safeCount = Math.max(1, Math.min(24, Number(count) || 6));
    const list = [];
    let cursor = fromMs;
    for (let i = 0; i < safeCount; i++) {
      const occ = this.nextOccurrence(rule, cursor);
      list.push(occ);
      cursor = occ.epochMs + 1000;
    }
    return list;
  }

  /** Summary for today (or a given dateStr) — useful for weekly-report tasks & UI status. */
  getWorkweekSummary(dateStr = null, nowMs = Date.now(), timeZone = DEFAULT_TIME_ZONE) {
    const today = dateStr ? (parseDateParts(dateStr), dateStr) : localPartsInZone(nowMs, timeZone).date;
    const todayInfo = this.getDayInfo(today);
    const isExactLast = this.isLastDayOfWorkweek(today);
    const latestCompletedEnd = isExactLast ? today : this.prevOrSameWorkweekLastDay(today);
    const currentEnd = this.nextOrSameWorkweekLastDay(today);
    const latestCompleted = this.getWorkweekRange(latestCompletedEnd);
    const activeWorkweek = this.getWorkweekRange(currentEnd);

    const yearsToCheck = new Set([
      parseDateParts(today).year,
      parseDateParts(addDays(today, 45)).year,
    ]);
    const yearStatus = [...yearsToCheck].sort((a, b) => a - b).map(y => {
      const loaded = this.loadYear(y);
      return {
        year: y,
        source: loaded.source,
        daysCount: loaded.overrides.size,
        isFallback: loaded.source.startsWith('fallback:'),
      };
    });

    return {
      today,
      todayInfo,
      isExactWorkweekLastDay: isExactLast,
      isCatchup: !isExactLast,
      activeWorkweek,
      latestCompletedWorkweek: latestCompleted,
      yearStatus,
    };
  }
}
