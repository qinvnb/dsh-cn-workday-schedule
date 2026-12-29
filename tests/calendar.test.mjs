import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import {
  ChinaWorkdayCalendar,
  assertValidTimeZone,
  formatOneShotRRule,
  localPartsInZone,
  resolveLocalDateTimeMs,
} from '../src/calendar.js';

function makeCalendar() {
  const tempCache = mkdtempSync(path.join(tmpdir(), 'cnws-cal-'));
  const cal = new ChinaWorkdayCalendar({ cacheDir: tempCache });
  return { cal, cleanup: () => rmSync(tempCache, { recursive: true, force: true }) };
}

test('2026 statutory holidays and makeup workweek boundaries match State Council schedule', () => {
  const { cal, cleanup } = makeCalendar();
  try {
    // 2026-01-04 is Sunday makeup workday flowing into Monday 2026-01-05 -> starts next workweek
    assert.equal(cal.isWorkday('2026-01-01'), false);
    assert.equal(cal.isWorkday('2026-01-04'), true);
    assert.equal(cal.isNextWeekSunday('2026-01-04'), true);
    assert.equal(cal.isLastDayOfWorkweek('2026-01-04'), false);
    assert.equal(cal.isFirstDayOfWorkweek('2026-01-04'), true);
    assert.deepEqual(cal.getWorkweekRange('2026-01-09'), {
      start: '2026-01-04',
      end: '2026-01-09',
      folderName: '2026-01-04-to-2026-01-09',
      cnDateRange: '2026 年 1 月 4 日至 1 月 9 日',
    });

    // 2026 Spring Festival makeup Saturdays
    assert.equal(cal.isLastDayOfWorkweek('2026-02-13'), false);
    assert.equal(cal.isLastDayOfWorkweek('2026-02-14'), true);
    assert.equal(cal.getWorkweekRange('2026-02-14').folderName, '2026-02-09-to-2026-02-14');
    assert.equal(cal.isLastDayOfWorkweek('2026-02-28'), true);
    assert.equal(cal.getWorkweekRange('2026-02-28').folderName, '2026-02-24-to-2026-02-28');

    // 2026 Labor Day: Thu Apr 30 ends before May 1-5 holiday; Sat May 9 ends May 6-9 week
    assert.equal(cal.isLastDayOfWorkweek('2026-04-30'), true);
    assert.equal(cal.isLastDayOfWorkweek('2026-05-09'), true);
    assert.equal(cal.getWorkweekRange('2026-05-09').folderName, '2026-05-06-to-2026-05-09');

    // 2026 Mid-Autumn & National Day
    assert.equal(cal.isNextWeekSunday('2026-09-20'), true);
    assert.equal(cal.isFirstDayOfWorkweek('2026-09-20'), true);
    assert.equal(cal.isLastDayOfWorkweek('2026-09-24'), true);
    assert.equal(cal.getWorkweekRange('2026-09-24').folderName, '2026-09-20-to-2026-09-24');
    assert.equal(cal.isLastDayOfWorkweek('2026-09-30'), true);
    assert.equal(cal.getWorkweekRange('2026-09-30').folderName, '2026-09-28-to-2026-09-30');
    assert.equal(cal.isLastDayOfWorkweek('2026-10-10'), true);
    assert.equal(cal.getWorkweekRange('2026-10-10').folderName, '2026-10-08-to-2026-10-10');

    // Cross-year boundary: 2026-12-31 is last day of workweek because 2027-01-01 is off
    assert.equal(cal.isLastDayOfWorkweek('2026-12-31'), true);
    assert.equal(cal.getWorkweekRange('2026-12-31').folderName, '2026-12-28-to-2026-12-31');

    // 2027 Spring Festival: Sunday 2027-01-31 makeup flows into Mon 2027-02-01..Thu 2027-02-04
    assert.equal(cal.isNextWeekSunday('2027-01-31'), true);
    assert.equal(cal.isLastDayOfWorkweek('2027-02-04'), true);
    assert.equal(cal.getWorkweekRange('2027-02-04').folderName, '2027-01-31-to-2027-02-04');
  } finally {
    cleanup();
  }
});

test('all 4 scheduling modes compute exact occurrences and handle before/after trigger time', () => {
  const { cal, cleanup } = makeCalendar();
  try {
    // Same day before 19:00 -> triggers today
    const friMorning = resolveLocalDateTimeMs('2026-12-04', '11:00', 'Asia/Shanghai');
    const sameDay = cal.nextOccurrence({ mode: 'workweek_last_day', time: '19:00', timeZone: 'Asia/Shanghai' }, friMorning);
    assert.equal(sameDay.date, '2026-12-04');
    assert.equal(sameDay.rrule, formatOneShotRRule('2026-12-04', '19:00', 'Asia/Shanghai'));

    // Same day at 19:00:01 -> triggers next week Friday 2026-12-11
    const friAfter = resolveLocalDateTimeMs('2026-12-04', '19:00', 'Asia/Shanghai') + 1000;
    const nextWeek = cal.nextOccurrence({ mode: 'workweek_last_day', time: '19:00', timeZone: 'Asia/Shanghai' }, friAfter);
    assert.equal(nextWeek.date, '2026-12-11');

    // Preview across New Year 2026 -> 2027 hits Thu 2026-12-31
    const decPreview = cal.previewOccurrences(
      { mode: 'workweek_last_day', time: '19:00', timeZone: 'Asia/Shanghai' },
      resolveLocalDateTimeMs('2026-12-20', '09:00', 'Asia/Shanghai'),
      3,
    );
    assert.deepEqual(
      decPreview.map(x => x.date),
      ['2026-12-25', '2026-12-31', '2027-01-08'],
    );
    assert.match(decPreview[1].annotation, /元旦/);

    // workweek_first_day hits Sunday makeup day 2027-01-31
    const firstDays = cal.previewOccurrences(
      { mode: 'workweek_first_day', time: '09:30', timeZone: 'Asia/Shanghai' },
      resolveLocalDateTimeMs('2027-01-25', '10:00', 'Asia/Shanghai'),
      2,
    );
    assert.deepEqual(firstDays.map(x => x.date), ['2027-01-31', '2027-02-14']);

    // every_workday skips 2027-01-01..01-03 and resumes Mon 2027-01-04
    const workdays = cal.previewOccurrences(
      { mode: 'every_workday', time: '09:00', timeZone: 'Asia/Shanghai' },
      resolveLocalDateTimeMs('2026-12-31', '08:00', 'Asia/Shanghai'),
      3,
    );
    assert.deepEqual(workdays.map(x => x.date), ['2026-12-31', '2027-01-04', '2027-01-05']);

    // month_last_workday: Feb 2026 ends on Saturday makeup workday 2026-02-28!
    const monthEnds = cal.previewOccurrences(
      { mode: 'month_last_workday', time: '18:00', timeZone: 'Asia/Shanghai' },
      resolveLocalDateTimeMs('2026-01-31', '09:00', 'Asia/Shanghai'),
      3,
    );
    assert.deepEqual(monthEnds.map(x => x.date), ['2026-02-28', '2026-03-31', '2026-04-30']);
  } finally {
    cleanup();
  }
});

test('formatter reuse preserves DST changes, fractional offsets and invalid-zone errors', () => {
  const local = date => localPartsInZone(Date.parse(date), 'America/New_York').time;
  assert.equal(local('2026-03-08T06:59:00Z'), '01:59');
  assert.equal(local('2026-03-08T07:00:00Z'), '03:00');
  assert.equal(local('2026-11-01T06:00:00Z'), '01:00');
  assert.equal(localPartsInZone(Date.parse('2026-11-01T00:00:00Z'), 'Asia/Kathmandu').time, '05:45');
  assert.equal(assertValidTimeZone(' Asia/Shanghai '), 'Asia/Shanghai');
  assert.throws(() => assertValidTimeZone('not/a/zone'), RangeError);
  assert.throws(() => assertValidTimeZone(' '), /non-empty/);
});

test('a new holiday table invalidates cached workweek matches in the preceding year', async t => {
  const cacheDir = mkdtempSync(path.join(tmpdir(), 'cnws-refresh-'));
  t.after(() => rmSync(cacheDir, { recursive: true, force: true }));
  const cal = new ChinaWorkdayCalendar({
    cacheDir, bundledDir: cacheDir,
    fetchImpl: async () => ({
      ok: true, json: async () => ({ year: 2027, days: [{ date: '2027-01-01', isOffDay: true, name: '元旦' }] }),
    }),
  });
  const anchor = resolveLocalDateTimeMs('2026-12-31', '08:00');
  const next = () => cal.nextOccurrence({ mode: 'workweek_last_day' }, anchor).date;
  assert.equal(next(), '2027-01-01');
  assert.equal((await cal.fetchYear(2027)).ok, true);
  assert.equal(next(), '2026-12-31');
  rmSync(path.join(cacheDir, 'cn_holidays_2027.json'));
  cal.clearMemoryCache();
  assert.equal(next(), '2027-01-01');
});

test('cached dates keep strict trigger boundaries, zone-specific instants and independent results', t => {
  const { cal, cleanup } = makeCalendar();
  t.after(cleanup);
  const sh = { mode: 'workweek_last_day', time: '19:00', timeZone: 'Asia/Shanghai' };
  const before = Date.parse('2026-12-31T10:59:59.999Z');
  const first = cal.nextOccurrence(sh, before);
  assert.equal(first.epochMs, before + 1);
  first.workweek.start = 'mutated';
  first.rrule = '';
  first.annotation = '';
  const again = cal.nextOccurrence(sh, before);
  assert.equal(again.workweek.start, '2026-12-28');
  assert.match(again.rrule, /20261231T190000/);
  assert.match(again.annotation, /元旦/);
  assert.equal(cal.nextOccurrence(sh, before + 1).date, '2027-01-08');
  assert.equal(cal.nextOccurrence({ ...sh, time: '18:00' }, before).date, '2027-01-08');
  const ny = { ...sh, timeZone: 'America/New_York' };
  const spring = cal.previewOccurrences(ny, Date.parse('2026-03-05T00:00:00Z'), 2);
  assert.deepEqual(spring.map(item => item.isoUtc), ['2026-03-07T00:00:00.000Z', '2026-03-13T23:00:00.000Z']);
  assert.deepEqual(cal.previewOccurrences(ny, Date.parse('2026-03-05T00:00:00Z'), 2), spring);
  assert.equal(cal.nextOccurrence({ ...sh, timeZone: 'Asia/Kathmandu' }, before).isoUtc, '2026-12-31T13:15:00.000Z');
  cal.clearMemoryCache();
  assert.equal(cal.matchCache.size, 0);
  assert.equal(cal.instantCache.size, 0);
});

test('fetchYear persists holiday-cn payload to cacheDir and activates immediately', async () => {
  const tempCache = mkdtempSync(path.join(tmpdir(), 'cnws-fetch-'));
  try {
    const fakePayload = {
      year: 2029,
      papers: ['https://example.invalid/2029'],
      days: [
        { name: '元旦', date: '2029-01-01', isOffDay: true },
        { name: '春节', date: '2029-02-17', isOffDay: false },
      ],
    };
    const cal = new ChinaWorkdayCalendar({
      cacheDir: tempCache,
      fetchImpl: async () => ({
        ok: true,
        status: 200,
        async json() {
          return fakePayload;
        },
      }),
    });

    assert.equal(cal.loadYear(2029).source, 'fallback:mon-fri');
    const fetched = await cal.fetchYear(2029);
    assert.equal(fetched.ok, true);
    assert.equal(fetched.source, 'cache:cn_holidays_2029.json');
    assert.equal(cal.isWorkday('2029-01-01'), false);
    assert.equal(cal.isWorkday('2029-02-17'), true);
  } finally {
    rmSync(tempCache, { recursive: true, force: true });
  }
});
