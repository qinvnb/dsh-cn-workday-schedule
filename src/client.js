window.__ModuleLoader__.load({
  id: 'dsh-cn-workday-schedule',
  factory(require) {
    const React = require('react');
    const h = React.createElement;
    const { useCallback, useEffect, useMemo, useRef, useState } = React;

    const API_BASE = '/dsh-cn-workday-schedule';
    const SECTION_ID = 'cn-workday-schedule';
    const DEFAULT_TZ = 'Asia/Shanghai';

    const I18N = {
      zh: {
        sectionLabel: '中国工作日定时',
        titleSettings: '中国法定工作日定时增强',
        titleBundle: '日历状态与任务托管',
        subSettings: '在 DSH 宿主机侧自动托管原生自动化任务，精准适配国务院法定节假日与周末调休补班，无需依赖模型手动改时间。',
        subBundle: '为已有自动化任务绑定中国法定节假日与调休规则；所有触发时间在宿主机侧自动推进。',
        syncBtn: '立即同步对账',
        syncingBtn: '对账中…',
        refreshBtn: '刷新节假日表',
        refreshingBtn: '刷新中…',
        todayLabel: (date, wd, kind) => `今日 ${date} ${wd} · ${kind}`,
        activeWorkweek: (s, e) => `当前工作周：${s} 至 ${e}`,
        yearReady: (y, n) => `${y} 年节假日已就绪（${n} 条）`,
        yearFallback: y => `${y} 年未缓存（暂按周一至周五）`,
        autoFetchLabel: '进入未缓存年份时自动从 holiday-cn 拉取官方节假日数据',
        loadingTasks: '正在读取 DSH 自动化任务列表…',
        scheduleUnavailable: '当前 Host 未启用原生调度服务（ctx.schedule 不可用），暂无法同步任务。',
        emptyTasks: '当前还没有原生自动化任务。请先在左侧「自动化任务」中创建一个任务，再回到这里为其绑定中国法定工作日规则。',
        boundActive: '已托管自动推进',
        boundDisabled: '托管已停用',
        dirtyBadge: '有未保存更改',
        collapse: '收起',
        editRule: '编辑规则',
        configureRule: '配置中国工作日规则',
        nextTrigger: t => `当前下次触发：${t}`,
        timeZonePill: tz => `时区：${tz}`,
        lastSyncLabel: (label, detail) => (detail ? `最近对账：${label}（${detail}）` : `最近对账：${label}`),
        ruleLabel: '触发规则（中国法定节假日 + 调休）',
        timeLabel: tz => `触发时刻（${tz}）`,
        timeInvalid: '请输入有效的 24 小时制时刻（如 19:00）。',
        saveAndAlign: '保存并对齐',
        realign: '重新对齐',
        bindAndActivate: '绑定并生效',
        savingBtn: '保存中…',
        resetBtn: '还原',
        unbindBtn: '解除托管',
        unbindingBtn: '解除中…',
        confirmUnbindBtn: '确认解除',
        cancelBtn: '取消',
        unbindConfirmHint: '解除后该任务将保留当前一次性（COUNT=1）触发规则，不再自动推进；如需普通周期循环，请前往「自动化任务」修改。',
        enabledCheckbox: '任务投递完成后自动推进到下一个中国法定触发日（手动暂停时不会强行恢复；修改后需点击保存）',
        pausedHint: '当前任务处于已暂停状态：保存规则不会强行恢复运行，待你在「自动化任务」恢复后将按此规则自动推进。',
        previewLoading: '正在计算接下来 5 次触发日期…',
        previewTitle: '接下来 5 次精确触发预览：',
        previewError: msg => `预览加载失败：${msg}`,
        retryBtn: '重试',
        workweekSpan: (s, e) => `工作周 ${s} ~ ${e}`,
        orphanedTitle: '已失效的托管绑定',
        orphanedDesc: '以下规则绑定的原生自动化任务已不存在，可一键清理残留配置：',
        cleanupBtn: '清理',
        notSet: '未设置',
        modes: {
          workweek_last_day: '每个工作周最后一天（推荐用于周报）',
          workweek_first_day: '每个工作周第一天',
          every_workday: '每个中国法定工作日',
          month_last_workday: '每月最后一个法定工作日',
        },
        status: { active: '运行中', paused: '已暂停', ended: '已结束' },
        dayKind: {
          normal_workday: '工作日',
          makeup_workday: '调休补班',
          statutory_holiday: '法定节假日',
          weekend: '周末',
        },
        syncAction: {
          aligned: '已对齐触发时间',
          advanced: '已推进至下次',
          skipped: '已跳过',
          missing: '任务不存在',
          error: '同步异常',
        },
        loadErr: msg => `加载状态失败：${msg}`,
        bindSavedAligned: (d, t) => `已保存规则，下次触发时间已对齐为 ${d} ${t}。`,
        bindSavedPaused: '已保存规则。当前任务已暂停，未强行恢复，恢复后将按此规则推进。',
        bindSaved: '已保存中国法定工作日规则。',
        unbindDone: '已解除该任务的自动推进托管。任务保留当前一次性触发规则，如需常规循环请在「自动化任务」中修改。',
        orphanCleaned: '已清理失效的绑定规则。',
        syncErr: (n, err) => `对账完成，但有 ${n} 个任务同步失败（${err}）。`,
        syncChanged: n => `对账完成：已更新 ${n} 个托管任务的下次触发时间。`,
        syncNoop: n => `对账完成：全部 ${n} 个托管任务均已对齐。`,
        refreshAllFail: detail => `节假日刷新失败（${detail}），将继续使用已缓存/内置数据。`,
        refreshPartial: (ok, fail) => `已刷新 ${ok}；${fail}，并已重新对账托管任务。`,
        refreshOk: ok => `已刷新节假日表：${ok}，并重新对账所有托管任务。`,
        refreshYearOk: (y, n) => `${y} 年（${n} 条）`,
        refreshYearFail: y => `${y} 年暂未获取到`,
        autoFetchOn: '已开启缺失年份节假日表自动拉取。',
        autoFetchOff: '已关闭自动联网拉取（仅使用本地缓存与内置节假日表）。',
      },
      en: {
        sectionLabel: 'Chinese workday schedule',
        titleSettings: 'Chinese workday schedule',
        titleBundle: 'Calendar status & task bindings',
        subSettings: 'Automatically advances native Automation tasks across Chinese statutory holidays and weekend makeup workdays on the Host.',
        subBundle: 'Bind native Automation tasks to Chinese statutory holiday and makeup-workday rules.',
        syncBtn: 'Sync now',
        syncingBtn: 'Syncing…',
        refreshBtn: 'Refresh holidays',
        refreshingBtn: 'Refreshing…',
        todayLabel: (date, wd, kind) => `Today ${date} (${wd}) · ${kind}`,
        activeWorkweek: (s, e) => `Current workweek: ${s} to ${e}`,
        yearReady: (y, n) => `${y} calendar ready (${n} overrides)`,
        yearFallback: y => `${y} uncached (Mon–Fri fallback)`,
        autoFetchLabel: 'Auto-fetch missing years from holiday-cn when needed',
        loadingTasks: 'Loading DSH automation tasks…',
        scheduleUnavailable: 'Native DSH schedule service (ctx.schedule) is unavailable in this host.',
        emptyTasks: 'No native automation tasks yet. Create a task in "Automation tasks" first, then return here to bind a Chinese workday rule.',
        boundActive: 'Auto-advancing',
        boundDisabled: 'Rule disabled',
        dirtyBadge: 'Unsaved changes',
        collapse: 'Hide',
        editRule: 'Edit rule',
        configureRule: 'Configure workday rule',
        nextTrigger: t => `Next trigger: ${t}`,
        timeZonePill: tz => `Zone: ${tz}`,
        lastSyncLabel: (label, detail) => (detail ? `Last sync: ${label} (${detail})` : `Last sync: ${label}`),
        ruleLabel: 'Schedule mode (Chinese holidays + makeup days)',
        timeLabel: tz => `Trigger time (${tz})`,
        timeInvalid: 'Enter a valid 24-hour HH:mm time (e.g. 19:00).',
        saveAndAlign: 'Save & align',
        realign: 'Re-align',
        bindAndActivate: 'Bind & activate',
        savingBtn: 'Saving…',
        resetBtn: 'Reset',
        unbindBtn: 'Unbind',
        unbindingBtn: 'Unbinding…',
        confirmUnbindBtn: 'Confirm unbind',
        cancelBtn: 'Cancel',
        unbindConfirmHint: 'Unbinding leaves this task on its current one-shot (COUNT=1) rule without auto-advancing. Edit it in "Automation tasks" if you want a regular recurrence.',
        enabledCheckbox: 'Auto-advance to the next Chinese statutory date after each delivery (paused tasks stay paused; click Save to apply)',
        pausedHint: 'This task is paused: saving the rule will not resume it until you resume it in "Automation tasks".',
        previewLoading: 'Calculating next 5 trigger dates…',
        previewTitle: 'Next 5 exact trigger dates:',
        previewError: msg => `Preview failed: ${msg}`,
        retryBtn: 'Retry',
        workweekSpan: (s, e) => `Workweek ${s} ~ ${e}`,
        orphanedTitle: 'Stale bindings',
        orphanedDesc: 'These bindings reference automation tasks that no longer exist:',
        cleanupBtn: 'Remove',
        notSet: 'Not set',
        modes: {
          workweek_last_day: 'Last day of each workweek (recommended for weekly reports)',
          workweek_first_day: 'First day of each workweek',
          every_workday: 'Every Chinese statutory workday',
          month_last_workday: 'Last statutory workday of each month',
        },
        status: { active: 'Active', paused: 'Paused', ended: 'Ended' },
        dayKind: {
          normal_workday: 'Workday',
          makeup_workday: 'Makeup workday',
          statutory_holiday: 'Statutory holiday',
          weekend: 'Weekend',
        },
        syncAction: {
          aligned: 'Aligned',
          advanced: 'Advanced',
          skipped: 'Skipped',
          missing: 'Task missing',
          error: 'Sync error',
        },
        loadErr: msg => `Failed to load status: ${msg}`,
        bindSavedAligned: (d, t) => `Rule saved and next trigger aligned to ${d} ${t}.`,
        bindSavedPaused: 'Rule saved. Task remains paused and was not force-resumed.',
        bindSaved: 'Chinese workday rule saved.',
        unbindDone: 'Rule removed. The task keeps its current one-shot schedule; edit it in "Automation tasks" for standard recurrence.',
        orphanCleaned: 'Removed stale binding.',
        syncErr: (n, err) => `Sync finished with ${n} failure(s) (${err}).`,
        syncChanged: n => `Sync finished: updated ${n} bound task(s).`,
        syncNoop: n => `Sync finished: all ${n} bound task(s) are already aligned.`,
        refreshAllFail: detail => `Holiday refresh failed (${detail}); continuing with cached/bundled data.`,
        refreshPartial: (ok, fail) => `Refreshed ${ok}; ${fail}. Reconciled bound tasks.`,
        refreshOk: ok => `Refreshed holiday calendars: ${ok}, and reconciled all bound tasks.`,
        refreshYearOk: (y, n) => `${y} (${n} days)`,
        refreshYearFail: y => `${y} unavailable`,
        autoFetchOn: 'Enabled automatic holiday fetching for uncached years.',
        autoFetchOff: 'Disabled automatic holiday fetching (local/bundled calendars only).',
      },
    };

    const MODE_IDS = ['workweek_last_day', 'workweek_first_day', 'every_workday', 'month_last_workday'];

    const PANEL_CSS = `
.cnws-root,
.cnws-root * {
  box-sizing: border-box;
}
.cnws-root {
  display: flex;
  flex-direction: column;
  gap: 14px;
  color: var(--dsw-alias-label-primary, inherit);
  font-family: var(--dsw-font-family, inherit);
  font-size: 13px;
  line-height: 1.55;
  width: 100%;
  min-width: 0;
}
.cnws-root input[type="checkbox"] {
  accent-color: var(--dsw-alias-brand-primary, var(--dsw-alias-state-business-primary, #2563eb));
}
.cnws-card {
  border: 1px solid var(--dsw-alias-settings-card-stroke, var(--dsw-alias-border-l4, rgba(128, 128, 128, 0.22)));
  border-radius: var(--dsw-radius-xl, var(--dsw-radius-md, 12px));
  padding: 14px 16px;
  background: var(--dsw-alias-settings-card-fill, var(--dsw-alias-bg-layer-2, rgba(128, 128, 128, 0.05)));
  min-width: 0;
}
.cnws-header {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  justify-content: space-between;
  gap: 10px;
}
.cnws-title {
  margin: 0;
  font-size: 14.5px;
  font-weight: 600;
  color: var(--dsw-alias-label-primary, inherit);
}
.cnws-sub {
  margin: 4px 0 0;
  font-size: 12px;
  color: var(--dsw-alias-label-secondary, inherit);
}
.cnws-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}
.cnws-btn {
  appearance: none;
  border: 1px solid var(--dsw-alias-border-l2, rgba(128, 128, 128, 0.3));
  background: var(--dsw-alias-bg-layer-1, transparent);
  color: var(--dsw-alias-label-primary, inherit);
  border-radius: var(--dsw-radius-sm, 8px);
  padding: 5px 11px;
  font-size: 12px;
  font-weight: 500;
  line-height: 1.4;
  cursor: pointer;
  white-space: nowrap;
  transition: opacity var(--ds-transition-duration-fast, 120ms) var(--ds-ease-in-out, ease),
    background-color var(--ds-transition-duration-fast, 120ms) var(--ds-ease-in-out, ease);
}
.cnws-btn:hover:not(:disabled) {
  background: var(--dsw-alias-interactive-bg-hover, rgba(128, 128, 128, 0.12));
}
.cnws-btn:focus-visible,
.cnws-select:focus-visible,
.cnws-input:focus-visible {
  outline: var(--dsw-focus-ring-width, 2px) solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary, #2563eb));
  outline-offset: 2px;
}
.cnws-btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}
.cnws-btn-primary {
  background: var(--dsw-alias-button-primary-fill, var(--dsw-alias-brand-primary, #2563eb));
  border-color: var(--dsw-alias-button-primary-fill, var(--dsw-alias-brand-primary, #2563eb));
  color: var(--dsw-alias-label-on-color, var(--dsw-alias-brand-primary-invert, #ffffff));
}
.cnws-btn-primary:hover:not(:disabled) {
  background: var(--dsw-alias-button-primary-hover, var(--dsw-alias-brand-primary, #1d4ed8));
  border-color: var(--dsw-alias-button-primary-hover, var(--dsw-alias-brand-primary, #1d4ed8));
}
.cnws-btn-danger {
  color: var(--dsw-alias-state-error-primary, #dc2626);
  border-color: color-mix(in srgb, var(--dsw-alias-state-error-primary, #dc2626) 40%, transparent);
}
.cnws-btn-danger:hover:not(:disabled) {
  background: var(--dsw-alias-interactive-bg-hover-danger, color-mix(in srgb, var(--dsw-alias-state-error-primary, #dc2626) 10%, transparent));
}
.cnws-meta-row {
  display: flex;
  flex-wrap: wrap;
  gap: 6px 8px;
  margin-top: 10px;
  align-items: center;
}
.cnws-pill {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 8px;
  border-radius: 999px;
  font-size: 11.5px;
  color: var(--dsw-alias-label-secondary, inherit);
  border: 1px solid var(--dsw-alias-border-l3, rgba(128, 128, 128, 0.24));
  background: var(--dsw-alias-bg-layer-1, rgba(128, 128, 128, 0.08));
  max-width: 100%;
}
.cnws-pill-ok {
  border-color: color-mix(in srgb, var(--dsw-alias-state-success-primary, #16a34a) 38%, transparent);
  color: var(--dsw-alias-state-success-primary, #16a34a);
}
.cnws-pill-warn {
  border-color: color-mix(in srgb, var(--dsw-alias-state-warn-primary, #d97706) 42%, transparent);
  color: var(--dsw-alias-state-warn-primary, #d97706);
}
.cnws-pill-err {
  border-color: color-mix(in srgb, var(--dsw-alias-state-error-primary, #dc2626) 42%, transparent);
  color: var(--dsw-alias-state-error-primary, #dc2626);
}
.cnws-pill-accent {
  border-color: color-mix(in srgb, var(--dsw-alias-state-business-primary, var(--dsw-alias-brand-primary, #2563eb)) 38%, transparent);
  color: var(--dsw-alias-brand-text, var(--dsw-alias-state-business-primary, var(--dsw-alias-brand-primary, #2563eb)));
}
.cnws-task-list {
  display: flex;
  flex-direction: column;
  gap: 12px;
}
fieldset.cnws-task-list {
  min-width: 0;
  padding: 0;
  margin: 0;
  border: 0;
}
.cnws-task-head {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  justify-content: space-between;
  gap: 8px;
}
.cnws-task-title-wrap {
  min-width: 0;
  flex: 1 1 180px;
}
.cnws-task-name {
  font-weight: 600;
  font-size: 13.5px;
  color: var(--dsw-alias-label-primary, inherit);
  word-break: break-word;
}
.cnws-task-id {
  font-family: var(--ds-font-family-code, ui-monospace, Consolas, monospace);
  font-size: 11px;
  color: var(--dsw-alias-label-tertiary, inherit);
  margin-top: 2px;
  word-break: break-all;
}
.cnws-form-wrap {
  margin-top: 12px;
  padding-top: 12px;
  border-top: 1px dashed var(--dsw-alias-border-l3, rgba(128, 128, 128, 0.22));
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.cnws-form-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
  gap: 10px;
  width: 100%;
}
.cnws-form-footer {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.cnws-field {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
}
.cnws-label {
  font-size: 11.5px;
  color: var(--dsw-alias-label-secondary, inherit);
}
.cnws-select, .cnws-input {
  width: 100%;
  min-width: 0;
  border: 1px solid var(--dsw-alias-border-l2, rgba(128, 128, 128, 0.3));
  border-radius: var(--dsw-radius-sm, 8px);
  padding: 5px 8px;
  font-size: 12.5px;
  background: var(--dsw-alias-bg-layer-1, var(--dsw-alias-bg-base, transparent));
  color: var(--dsw-alias-label-primary, inherit);
  min-height: 32px;
}
.cnws-select option {
  background: var(--dsw-alias-bg-overlay, var(--dsw-alias-bg-layer-1, Canvas));
  color: var(--dsw-alias-label-primary, CanvasText);
}
.cnws-preview {
  padding: 8px 10px;
  border-radius: var(--dsw-radius-sm, 8px);
  background: var(--dsw-alias-bg-layer-1, rgba(128, 128, 128, 0.06));
  border: 1px solid var(--dsw-alias-border-l4, rgba(128, 128, 128, 0.16));
}
.cnws-preview-title {
  font-size: 11.5px;
  font-weight: 600;
  color: var(--dsw-alias-label-secondary, inherit);
  margin-bottom: 6px;
}
.cnws-preview-items {
  display: flex;
  flex-direction: column;
  gap: 4px;
  margin: 0;
  padding: 0;
  list-style: none;
  font-size: 12px;
}
.cnws-preview-item {
  display: flex;
  flex-wrap: wrap;
  gap: 6px 8px;
  align-items: center;
}
.cnws-preview-week {
  color: var(--dsw-alias-label-tertiary, inherit);
}
.cnws-mono {
  font-family: var(--ds-font-family-code, ui-monospace, Consolas, monospace);
}
.cnws-notice {
  margin: 0;
  padding: 8px 12px;
  border-radius: var(--dsw-radius-sm, 8px);
  font-size: 12px;
  color: var(--dsw-alias-label-primary, inherit);
  background: var(--dsw-alias-bg-layer-1, transparent);
  border: 1px solid var(--dsw-alias-border-l3, rgba(128, 128, 128, 0.25));
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.cnws-notice-err {
  border-color: color-mix(in srgb, var(--dsw-alias-state-error-primary, #dc2626) 45%, transparent);
  color: var(--dsw-alias-state-error-primary, #dc2626);
}
.cnws-notice-warn {
  border-color: color-mix(in srgb, var(--dsw-alias-state-warn-primary, #d97706) 45%, transparent);
  color: var(--dsw-alias-state-warn-primary, #d97706);
}
.cnws-checkbox-row {
  display: inline-flex;
  align-items: flex-start;
  gap: 6px;
  font-size: 12px;
  color: var(--dsw-alias-label-secondary, inherit);
  cursor: pointer;
}
.cnws-checkbox-row input {
  margin-top: 2px;
}
.cnws-orphan-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 6px 8px;
  border-radius: var(--dsw-radius-sm, 8px);
  background: var(--dsw-alias-bg-layer-1, transparent);
  border: 1px solid var(--dsw-alias-border-l4, rgba(128, 128, 128, 0.16));
}
`;

    function CalendarIcon({ size = 16 }) {
      return h(
        'svg',
        {
          width: size,
          height: size,
          viewBox: '0 0 24 24',
          fill: 'none',
          stroke: 'currentColor',
          strokeWidth: 1.8,
          strokeLinecap: 'round',
          strokeLinejoin: 'round',
          'aria-hidden': true,
        },
        h('rect', { x: 3, y: 4, width: 18, height: 17, rx: 3 }),
        h('line', { x1: 8, y1: 2, x2: 8, y2: 6 }),
        h('line', { x1: 16, y1: 2, x2: 16, y2: 6 }),
        h('line', { x1: 3, y1: 10, x2: 21, y2: 10 }),
        h('path', { d: 'M9 15.5l2 2 4-4' }),
      );
    }

    async function apiFetch(subPath, options) {
      const res = await fetch(`${API_BASE}${subPath}`, {
        credentials: 'same-origin',
        headers: { 'content-type': 'application/json', ...(options?.headers ?? {}) },
        ...options,
      });
      const data = await res.json().catch(() => ({ ok: false, error: `HTTP ${res.status}` }));
      if (!res.ok || data?.ok === false) {
        throw new Error(data?.error || `HTTP ${res.status}`);
      }
      return data;
    }

    const formatters = new Map();
    function formatLocalTime(iso, timeZone, lang, notSetText) {
      if (!iso) return notSetText;
      try {
        const key = `${lang}:${timeZone || DEFAULT_TZ}`;
        let formatter = formatters.get(key);
        if (!formatter) {
          formatter = new Intl.DateTimeFormat(lang === 'en' ? 'en-US' : 'zh-CN', {
            timeZone: timeZone || DEFAULT_TZ,
            year: 'numeric',
            month: '2-digit',
            day: '2-digit',
            hour: '2-digit',
            minute: '2-digit',
            hourCycle: 'h23',
          });
          if (formatters.size >= 32) formatters.delete(formatters.keys().next().value);
          formatters.set(key, formatter);
        }
        return formatter.format(new Date(iso));
      } catch {
        return iso;
      }
    }

    function detectLang(localeSvc) {
      const raw = String(
        localeSvc?.current?.()
        ?? localeSvc?.language
        ?? (typeof navigator !== 'undefined' ? navigator.language : 'zh'),
      ).toLowerCase();
      return raw.startsWith('en') ? 'en' : 'zh';
    }

    // Compare only what the card displays. The host may update timestamps on
    // each reconciliation even when the rule and all five dates are identical.
    function sameCard(a, b) {
      if (!a || a.title !== b.title || a.status !== b.status || a.scheduledAt !== b.scheduledAt
        || a.binding?.mode !== b.binding?.mode || a.binding?.time !== b.binding?.time
        || a.binding?.timeZone !== b.binding?.timeZone || a.binding?.enabled !== b.binding?.enabled
        || a.lastSync?.action !== b.lastSync?.action || a.lastSync?.error !== b.lastSync?.error
        || a.lastSync?.reason !== b.lastSync?.reason || a.upcoming.length !== b.upcoming.length) return false;
      return a.upcoming.every((day, i) => {
        const next = b.upcoming[i];
        return day.date === next.date && day.time === next.time && day.weekday === next.weekday
          && day.weekdayZh === next.weekdayZh && day.annotation === next.annotation
          && day.workweek?.start === next.workweek?.start && day.workweek?.end === next.workweek?.end;
      });
    }

    function taskRows(previous, tasks, previews) {
      const byId = new Map(previous?.map(task => [task.id, task]));
      const rows = (tasks ?? []).map(task => {
        // Older hosts include the occurrences on each task.
        const upcoming = previews?.[task.previewIndex] ?? task.upcoming ?? [];
        const next = { ...task, upcoming };
        const old = byId.get(task.id);
        return sameCard(old, next) ? old : next;
      });
      return previous?.length === rows.length && rows.every((row, i) => previous[i] === row) ? previous : rows;
    }

    // One debounce timer and one in-flight request per distinct visible draft.
    // Only subscribed cards need a refresh when the host clock or calendar changes.
    function createDraftPreviews() {
      const groups = new Map();
      let version;
      function request(query, group) {
        const controller = new AbortController();
        const { signal } = controller;
        const timer = setTimeout(async () => {
          let result;
          try {
            const data = await apiFetch(`/preview?${query}&view=panel`, { signal });
            result = { items: data.occurrences };
          } catch (err) {
            result = { error: err.message };
          }
          if (signal.aborted) return;
          group.cancel = null;
          for (const notify of group.listeners) notify(result);
        }, 150);
        group.cancel = () => { clearTimeout(timer); controller.abort(); };
      }
      return {
        watch(query, notify) {
          let group = groups.get(query);
          if (!group) {
            group = { listeners: new Set(), cancel: null };
            groups.set(query, group);
          }
          group.listeners.add(notify);
          notify(null);
          if (!group.cancel) request(query, group);
          return () => {
            group.listeners.delete(notify);
            if (!group.listeners.size) {
              group.cancel?.();
              groups.delete(query);
            }
          };
        },
        refresh(next, force) {
          if (!force && version === next) return;
          version = next;
          for (const [query, group] of groups) {
            group.cancel?.();
            for (const notify of group.listeners) notify(null);
            request(query, group);
          }
        },
      };
    }

    const TaskCard = React.memo(function TaskCard({ task, lang, dict, pendingAction, cardNotice, onBind, onUnbind, drafts }) {
      const bound = Boolean(task.binding);
      const effectiveTz = task.binding?.timeZone ?? DEFAULT_TZ;
      const [expanded, setExpanded] = useState(bound);
      const [mode, setMode] = useState(task.binding?.mode ?? 'workweek_last_day');
      const [time, setTime] = useState(task.binding?.time ?? '19:00');
      const [enabled, setEnabled] = useState(task.binding?.enabled ?? true);
      const [confirmingUnbind, setConfirmingUnbind] = useState(false);
      const [validationError, setValidationError] = useState(null);
      const [draftPreview, setDraftPreview] = useState(null);
      const [previewNonce, setPreviewNonce] = useState(0);

      useEffect(() => {
        if (task.binding) {
          setMode(task.binding.mode);
          setTime(task.binding.time);
          setEnabled(task.binding.enabled);
          setExpanded(true);
        } else {
          setEnabled(true);
          setConfirmingUnbind(false);
        }
        setValidationError(null);
      }, [task.binding?.mode, task.binding?.time, task.binding?.enabled, bound]);

      const validTime = /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time);

      // A status response already contains five occurrences per saved rule.
      // Read them directly so a holiday refresh replaces existing previews.
      const saved = bound && mode === task.binding.mode && time === task.binding.time && task.upcoming?.length
        ? task.upcoming : null;
      const query = expanded && validTime && !saved
        ? new URLSearchParams({ mode, time, timeZone: effectiveTz, count: '5' }).toString() : null;
      const draft = query && draftPreview?.query === query && draftPreview.nonce === previewNonce ? draftPreview : null;
      const previewList = saved ?? draft?.items ?? [];
      const previewError = draft?.error;
      const previewLoading = Boolean(query && !draft);

      useEffect(() => {
        if (!query) return;
        return drafts.watch(query, result => {
          setDraftPreview(result && { query, nonce: previewNonce, ...result });
        });
      }, [query, previewNonce, drafts]);

      const busy = pendingAction !== null;
      const savingThis = pendingAction === `bind:${task.id}`;
      const unbindingThis = pendingAction === `unbind:${task.id}`;

      const isDirty = bound && (
        mode !== task.binding.mode
        || time !== task.binding.time
        || enabled !== task.binding.enabled
      );
      const statusText = dict.status[task.status] ?? task.status;
      const syncActionLabel = task.lastSync?.action && task.lastSync.action !== 'noop'
        ? (dict.syncAction[task.lastSync.action] ?? task.lastSync.action)
        : null;
      const syncDetail = task.lastSync?.error || task.lastSync?.reason || '';

      const modeInputId = `cnws-mode-${task.id}`;
      const timeInputId = `cnws-time-${task.id}`;

      const handleReset = () => {
        if (!task.binding) return;
        setMode(task.binding.mode);
        setTime(task.binding.time);
        setEnabled(task.binding.enabled);
        setValidationError(null);
      };

      const handleSubmitBind = () => {
        if (!validTime) {
          setValidationError(dict.timeInvalid);
          return;
        }
        setValidationError(null);
        setConfirmingUnbind(false);
        onBind(task.id, {
          mode,
          time,
          timeZone: effectiveTz,
          enabled: bound ? enabled : true,
        });
      };

      return h(
        'div',
        { className: 'cnws-card' },
        h(
          'div',
          { className: 'cnws-task-head' },
          h(
            'div',
            { className: 'cnws-task-title-wrap' },
            h('div', { className: 'cnws-task-name' }, task.title),
            h('div', { className: 'cnws-task-id' }, task.id),
          ),
          h(
            'div',
            { className: 'cnws-actions' },
            h(
              'span',
              { className: `cnws-pill ${task.status === 'active' ? 'cnws-pill-ok' : 'cnws-pill-warn'}` },
              statusText,
            ),
            bound
              ? h(
                  'span',
                  { className: `cnws-pill ${task.binding.enabled ? 'cnws-pill-accent' : 'cnws-pill-warn'}` },
                  task.binding.enabled ? dict.boundActive : dict.boundDisabled,
                )
              : null,
            isDirty
              ? h('span', { className: 'cnws-pill cnws-pill-warn' }, dict.dirtyBadge)
              : null,
            h(
              'button',
              {
                type: 'button',
                className: 'cnws-btn',
                disabled: busy,
                onClick: () => {
                  setExpanded(v => !v);
                  setConfirmingUnbind(false);
                },
              },
              expanded ? dict.collapse : (bound ? dict.editRule : dict.configureRule),
            ),
          ),
        ),
        h(
          'div',
          { className: 'cnws-meta-row' },
          h('span', { className: 'cnws-pill' }, dict.nextTrigger(formatLocalTime(task.scheduledAt, effectiveTz, lang, dict.notSet))),
          effectiveTz !== DEFAULT_TZ
            ? h('span', { className: 'cnws-pill' }, dict.timeZonePill(effectiveTz))
            : null,
          syncActionLabel
            ? h(
                'span',
                {
                  className: `cnws-pill ${task.lastSync?.action === 'error' ? 'cnws-pill-err' : (task.lastSync?.action === 'skipped' ? 'cnws-pill-warn' : '')}`,
                  title: syncDetail,
                },
                dict.lastSyncLabel(syncActionLabel, syncDetail),
              )
            : null,
        ),
        cardNotice
          ? h(
              'p',
              {
                className: `cnws-notice ${cardNotice.error ? 'cnws-notice-err' : ''}`,
                style: { marginTop: '10px' },
                role: cardNotice.error ? 'alert' : 'status',
              },
              cardNotice.text,
            )
          : null,
        expanded
          ? h(
              'div',
              { className: 'cnws-form-wrap' },
              h(
                'div',
                { className: 'cnws-form-grid' },
                h(
                  'div',
                  { className: 'cnws-field' },
                  h('label', { className: 'cnws-label', htmlFor: modeInputId }, dict.ruleLabel),
                  h(
                    'select',
                    {
                      id: modeInputId,
                      className: 'cnws-select',
                      value: mode,
                      disabled: busy,
                      onChange: e => setMode(e.target.value),
                    },
                    ...MODE_IDS.map(id => h('option', { key: id, value: id }, dict.modes[id])),
                  ),
                ),
                h(
                  'div',
                  { className: 'cnws-field' },
                  h('label', { className: 'cnws-label', htmlFor: timeInputId }, dict.timeLabel(effectiveTz)),
                  h('input', {
                    id: timeInputId,
                    className: 'cnws-input',
                    type: 'time',
                    value: time,
                    disabled: busy,
                    onChange: e => {
                      setTime(e.target.value);
                      setValidationError(null);
                    },
                  }),
                ),
              ),
              validationError
                ? h('p', { className: 'cnws-notice cnws-notice-err', role: 'alert' }, validationError)
                : null,
              task.status === 'paused'
                ? h('p', { className: 'cnws-notice cnws-notice-warn', role: 'status' }, dict.pausedHint)
                : null,
              bound
                ? h(
                    'label',
                    { className: 'cnws-checkbox-row' },
                    h('input', {
                      type: 'checkbox',
                      checked: enabled,
                      disabled: busy,
                      onChange: e => setEnabled(e.target.checked),
                    }),
                    h('span', null, dict.enabledCheckbox),
                  )
                : null,
              h(
                'div',
                { className: 'cnws-form-footer' },
                h(
                  'div',
                  { className: 'cnws-actions' },
                  h(
                    'button',
                    {
                      type: 'button',
                      className: 'cnws-btn cnws-btn-primary',
                      disabled: busy || !validTime,
                      onClick: handleSubmitBind,
                    },
                    savingThis
                      ? dict.savingBtn
                      : (bound ? (isDirty ? dict.saveAndAlign : dict.realign) : dict.bindAndActivate),
                  ),
                  isDirty
                    ? h(
                        'button',
                        {
                          type: 'button',
                          className: 'cnws-btn',
                          disabled: busy,
                          onClick: handleReset,
                        },
                        dict.resetBtn,
                      )
                    : null,
                ),
                bound
                  ? (confirmingUnbind
                      ? h(
                          'div',
                          { className: 'cnws-actions' },
                          h(
                            'button',
                            {
                              type: 'button',
                              className: 'cnws-btn cnws-btn-danger',
                              disabled: busy,
                              onClick: () => {
                                setConfirmingUnbind(false);
                                onUnbind(task.id);
                              },
                            },
                            unbindingThis ? dict.unbindingBtn : dict.confirmUnbindBtn,
                          ),
                          h(
                            'button',
                            {
                              type: 'button',
                              className: 'cnws-btn',
                              disabled: busy,
                              onClick: () => setConfirmingUnbind(false),
                            },
                            dict.cancelBtn,
                          ),
                        )
                      : h(
                          'button',
                          {
                            type: 'button',
                            className: 'cnws-btn cnws-btn-danger',
                            disabled: busy,
                            onClick: () => setConfirmingUnbind(true),
                          },
                          unbindingThis ? dict.unbindingBtn : dict.unbindBtn,
                        ))
                  : null,
              ),
              confirmingUnbind
                ? h('p', { className: 'cnws-notice cnws-notice-warn', role: 'status' }, dict.unbindConfirmHint)
                : null,
              previewError
                ? h(
                    'div',
                    { className: 'cnws-notice cnws-notice-err', role: 'alert' },
                    h('span', null, dict.previewError(previewError)),
                    h(
                      'button',
                      {
                        type: 'button',
                        className: 'cnws-btn',
                        onClick: () => setPreviewNonce(n => n + 1),
                      },
                      dict.retryBtn,
                    ),
                  )
                : previewLoading && previewList.length === 0
                  ? h('div', { className: 'cnws-preview' }, h('div', { className: 'cnws-preview-title' }, dict.previewLoading))
                  : previewList.length > 0
                    ? h(
                        'div',
                        { className: 'cnws-preview', style: previewLoading ? { opacity: 0.65 } : undefined },
                        h('div', { className: 'cnws-preview-title' }, previewLoading ? dict.previewLoading : dict.previewTitle),
                        h(
                          'ul',
                          { className: 'cnws-preview-items' },
                          ...previewList.map(item =>
                            h(
                              'li',
                              { key: item.date, className: 'cnws-preview-item' },
                              h('span', { className: 'cnws-mono' }, `${item.date} ${item.time}`),
                              h('span', null, lang === 'en' ? item.weekday : item.weekdayZh),
                              item.workweek
                                ? h('span', { className: 'cnws-preview-week' }, dict.workweekSpan(item.workweek.start, item.workweek.end))
                                : null,
                              item.annotation
                                ? h('span', { className: 'cnws-pill cnws-pill-warn' }, item.annotation)
                                : null,
                            ),
                          ),
                        ),
                      )
                    : null,
            )
          : null,
      );
    });

    function WorkdaySchedulePanel({ subscribeScheduleChanged, getLocaleService, view }) {
      const lang = detectLang(getLocaleService?.());
      const dict = I18N[lang] ?? I18N.zh;
      const [status, setStatus] = useState(null);
      const [loading, setLoading] = useState(true);
      const [pendingAction, setPendingAction] = useState(null);
      const [notice, setNotice] = useState(null);
      const [taskNotices, setTaskNotices] = useState({});
      const statusRequest = useRef(null);
      const refreshTimer = useRef(null);
      const mounted = useRef(false);
      const drafts = useMemo(createDraftPreviews, []);

      const load = useCallback(async (refreshHolidays = false, waitForCalendar = false) => {
        if (!mounted.current) return;
        clearTimeout(refreshTimer.current);
        statusRequest.current?.abort();
        const controller = new AbortController();
        statusRequest.current = controller;
        const { signal } = controller;
        let followUp = false;
        try {
          const query = waitForCalendar ? '&waitForCalendar=1' : '';
          const data = await apiFetch('/status?view=panel' + query, { signal });
          if (signal.aborted) return;
          followUp = data.calendarPending && !waitForCalendar;
          // Legacy responses have no host-provided calendar/clock version.
          drafts.refresh(data.previewVersion ?? Math.floor(Date.now() / 60000), refreshHolidays);
          const { previews, tasks, ...rest } = data;
          setStatus(previous => ({ ...rest, tasks: taskRows(previous?.tasks, tasks, previews) }));
        } catch (err) {
          if (!signal.aborted) setNotice({ error: true, text: dict.loadErr(err.message) });
        } finally {
          if (!signal.aborted) {
            statusRequest.current = null;
            setLoading(false);
          }
        }
        // Show the first snapshot immediately. A prefetch may update dates
        // without a schedule edit, so request one fresh snapshot on completion.
        if (followUp && !signal.aborted) void load(false, true);
      }, [dict, drafts]);

      useEffect(() => {
        mounted.current = true;
        load();
        const unsubscribe = subscribeScheduleChanged?.(() => {
          clearTimeout(refreshTimer.current);
          refreshTimer.current = setTimeout(load, 200);
        });
        return () => {
          mounted.current = false;
          unsubscribe?.();
          clearTimeout(refreshTimer.current);
          statusRequest.current?.abort();
        };
      }, [subscribeScheduleChanged, load]);

      const runGlobalAction = useCallback(async (actionKey, fn, formatSuccess) => {
        setPendingAction(actionKey);
        setNotice(null);
        try {
          const result = await fn();
          await load(actionKey === 'refresh');
          const msg = typeof formatSuccess === 'function' ? formatSuccess(result) : formatSuccess;
          setNotice(typeof msg === 'object' && msg !== null ? msg : { error: false, text: msg });
        } catch (err) {
          setNotice({ error: true, text: err.message });
        } finally {
          setPendingAction(null);
        }
      }, [load]);

      const runTaskAction = useCallback(async (taskId, actionKey, fn, formatSuccess) => {
        setPendingAction(actionKey);
        setTaskNotices(prev => ({ ...prev, [taskId]: null }));
        try {
          const result = await fn();
          await load();
          const msg = typeof formatSuccess === 'function' ? formatSuccess(result) : formatSuccess;
          const nextNotice = typeof msg === 'object' && msg !== null ? msg : { error: false, text: msg };
          setTaskNotices(prev => ({ ...prev, [taskId]: nextNotice }));
        } catch (err) {
          setTaskNotices(prev => ({ ...prev, [taskId]: { error: true, text: err.message } }));
        } finally {
          setPendingAction(null);
        }
      }, [load]);

      const handleBind = useCallback(
        (taskId, rule) =>
          runTaskAction(
            taskId,
            `bind:${taskId}`,
            () => apiFetch('/bind', { method: 'POST', body: JSON.stringify({ taskId, rule }) }),
            res => {
              const sync = res?.sync;
              if (sync?.action === 'skipped' && /paused/i.test(String(sync.reason ?? ''))) {
                return dict.bindSavedPaused;
              }
              if (sync?.nextDate) {
                return dict.bindSavedAligned(sync.nextDate, sync.nextTime);
              }
              return dict.bindSaved;
            },
          ),
        [runTaskAction, dict],
      );

      const handleUnbind = useCallback(
        taskId =>
          runTaskAction(
            taskId,
            `unbind:${taskId}`,
            () => apiFetch('/unbind', { method: 'POST', body: JSON.stringify({ taskId }) }),
            dict.unbindDone,
          ),
        [runTaskAction, dict],
      );

      const handleCleanupOrphan = useCallback(
        taskId =>
          runGlobalAction(
            `unbind:${taskId}`,
            () => apiFetch('/unbind', { method: 'POST', body: JSON.stringify({ taskId }) }),
            dict.orphanCleaned,
          ),
        [runGlobalAction, dict],
      );

      const handleSync = useCallback(
        () =>
          runGlobalAction(
            'sync',
            () => apiFetch('/sync', { method: 'POST', body: JSON.stringify({}) }),
            res => {
              const items = res?.items ?? [];
              const changed = items.filter(x => x.action === 'aligned' || x.action === 'advanced').length;
              const errors = items.filter(x => x.action === 'error');
              if (errors.length > 0) {
                return { error: true, text: dict.syncErr(errors.length, errors[0].error) };
              }
              return changed > 0 ? dict.syncChanged(changed) : dict.syncNoop(items.length);
            },
          ),
        [runGlobalAction, dict],
      );

      const handleRefreshHolidays = useCallback(
        () =>
          runGlobalAction(
            'refresh',
            () => apiFetch('/refresh-holidays', { method: 'POST', body: JSON.stringify({}) }),
            res => {
              const results = res?.results ?? [];
              const okList = results.filter(r => r.ok);
              const failList = results.filter(r => !r.ok);
              if (okList.length === 0 && failList.length > 0) {
                return {
                  error: true,
                  text: dict.refreshAllFail(failList.map(r => `${r.year}: ${r.error}`).join('; ')),
                };
              }
              const sep = lang === 'en' ? ', ' : '、';
              const okSummary = okList.map(r => dict.refreshYearOk(r.year, r.daysCount)).join(sep);
              if (failList.length > 0) {
                return {
                  error: false,
                  text: dict.refreshPartial(okSummary, failList.map(r => dict.refreshYearFail(r.year)).join(sep)),
                };
              }
              return dict.refreshOk(okSummary);
            },
          ),
        [runGlobalAction, dict, lang],
      );

      const handleToggleAutoFetch = useCallback(
        next =>
          runGlobalAction(
            'settings',
            () => apiFetch('/settings', { method: 'POST', body: JSON.stringify({ autoFetchHolidays: next }) }),
            next ? dict.autoFetchOn : dict.autoFetchOff,
          ),
        [runGlobalAction, dict],
      );

      const summary = status?.summary;
      const orphaned = status?.orphanedBindings ?? [];
      const sortedTasks = useMemo(() => {
        const list = [...(status?.tasks ?? [])];
        const rank = t => (t.binding ? 0 : (t.status === 'active' ? 1 : 2));
        return list.sort((a, b) => rank(a) - rank(b));
      }, [status?.tasks]);

      const cards = useMemo(() => sortedTasks.map(task => h(TaskCard, {
        key: task.id,
        task,
        lang,
        dict,
        drafts,
        pendingAction: pendingAction === `bind:${task.id}` || pendingAction === `unbind:${task.id}` ? pendingAction : null,
        cardNotice: taskNotices[task.id] ?? null,
        onBind: handleBind,
        onUnbind: handleUnbind,
      })), [sortedTasks, lang, dict, drafts, pendingAction, taskNotices, handleBind, handleUnbind]);

      const dayKindText = useMemo(
        () => dict.dayKind[summary?.todayInfo?.kind] ?? dict.dayKind.normal_workday,
        [summary?.todayInfo?.kind, dict],
      );
      const busy = pendingAction !== null;

      return h(
        'div',
        { className: 'cnws-root' },
        h('style', null, PANEL_CSS),
        h(
          'div',
          { className: 'cnws-card' },
          h(
            'div',
            { className: 'cnws-header' },
            h(
              'div',
              { style: { flex: '1 1 220px', minWidth: 0 } },
              h('h3', { className: 'cnws-title' }, view === 'bundle' ? dict.titleBundle : dict.titleSettings),
              h('p', { className: 'cnws-sub' }, view === 'bundle' ? dict.subBundle : dict.subSettings),
            ),
            h(
              'div',
              { className: 'cnws-actions' },
              h(
                'button',
                { type: 'button', className: 'cnws-btn', disabled: busy || loading, onClick: handleSync },
                pendingAction === 'sync' ? dict.syncingBtn : dict.syncBtn,
              ),
              h(
                'button',
                { type: 'button', className: 'cnws-btn', disabled: busy || loading, onClick: handleRefreshHolidays },
                pendingAction === 'refresh' ? dict.refreshingBtn : dict.refreshBtn,
              ),
            ),
          ),
          summary
            ? h(
                'div',
                { className: 'cnws-meta-row' },
                h(
                  'span',
                  { className: `cnws-pill ${summary.todayInfo.isWorkday ? 'cnws-pill-ok' : 'cnws-pill-warn'}` },
                  dict.todayLabel(
                    summary.today,
                    lang === 'en' ? summary.todayInfo.weekday : summary.todayInfo.weekdayZh,
                    dayKindText,
                  ),
                ),
                h(
                  'span',
                  { className: 'cnws-pill' },
                  dict.activeWorkweek(summary.activeWorkweek.start, summary.activeWorkweek.end),
                ),
                ...(summary.yearStatus ?? []).map(y =>
                  h(
                    'span',
                    {
                      key: y.year,
                      className: `cnws-pill ${y.isFallback ? 'cnws-pill-warn' : 'cnws-pill-ok'}`,
                      title: y.source,
                    },
                    y.isFallback ? dict.yearFallback(y.year) : dict.yearReady(y.year, y.daysCount),
                  ),
                ),
              )
            : null,
          status
            ? h(
                'label',
                { className: 'cnws-checkbox-row', style: { marginTop: '10px' } },
                h('input', {
                  type: 'checkbox',
                  checked: Boolean(status.autoFetchHolidays),
                  disabled: busy,
                  onChange: e => handleToggleAutoFetch(e.target.checked),
                }),
                h('span', null, dict.autoFetchLabel),
              )
            : null,
        ),
        status && status.scheduleAvailable === false
          ? h('p', { className: 'cnws-notice cnws-notice-warn', role: 'alert' }, dict.scheduleUnavailable)
          : null,
        notice
          ? h(
              'p',
              {
                className: `cnws-notice ${notice.error ? 'cnws-notice-err' : ''}`,
                role: notice.error ? 'alert' : 'status',
              },
              notice.text,
            )
          : null,
        loading
          ? h('div', { className: 'cnws-card' }, dict.loadingTasks)
          : sortedTasks.length === 0
            ? h('div', { className: 'cnws-card' }, dict.emptyTasks)
            : h(
                'fieldset',
                { className: 'cnws-task-list', disabled: busy },
                ...cards,
              ),
        orphaned.length > 0
          ? h(
              'div',
              { className: 'cnws-card' },
              h('h4', { className: 'cnws-title', style: { fontSize: '13.5px' } }, dict.orphanedTitle),
              h('p', { className: 'cnws-sub', style: { marginBottom: '10px' } }, dict.orphanedDesc),
              h(
                'div',
                { className: 'cnws-task-list' },
                ...orphaned.map(item =>
                  h(
                    'div',
                    { key: item.taskId, className: 'cnws-orphan-row' },
                    h('span', { className: 'cnws-mono' }, `${item.taskId} (${item.rule.mode} ${item.rule.time})`),
                    h(
                      'button',
                      {
                        type: 'button',
                        className: 'cnws-btn cnws-btn-danger',
                        disabled: busy,
                        onClick: () => handleCleanupOrphan(item.taskId),
                      },
                      dict.cleanupBtn,
                    ),
                  ),
                ),
              ),
            )
          : null,
      );
    }

    return {
      inject: ['slots'],
      apply(ctx) {
        const listeners = new Set();
        const subscribeScheduleChanged = fn => {
          listeners.add(fn);
          return () => listeners.delete(fn);
        };

        // Reactively attach to remote once available so schedule/changed updates never miss.
        ctx.inject?.(['remote'], child => {
          const remote = child.get?.('remote') ?? child.remote;
          if (!remote || typeof remote.$on !== 'function') return;
          const off = remote.$on('schedule/changed', () => {
            for (const fn of listeners) {
              try {
                fn();
              } catch {
                // Keep other listeners running.
              }
            }
          });
          child.effect?.(() => off);
        });

        const getLocaleService = () => ctx.get?.('locale') ?? ctx.locale ?? null;
        const getSectionLabel = () => {
          const lang = detectLang(getLocaleService());
          return (I18N[lang] ?? I18N.zh).sectionLabel;
        };

        const disposeBundle = ctx.slots.inject('plugins.bundle.config', () =>
          ctx.slots.register(
            {
              name: 'plugins.bundle.config',
              key: 'dsh-cn-workday-schedule',
            },
            () => h(WorkdaySchedulePanel, { subscribeScheduleChanged, getLocaleService, view: 'bundle' }),
          ),
        );

        let disposeSection = null;
        let disposeIcon = null;
        try {
          disposeSection = ctx.slots.inject('settings.section', () =>
            ctx.slots.register(
              {
                name: 'settings.section',
                id: SECTION_ID,
                order: 35,
                label: getSectionLabel,
              },
              () => h(WorkdaySchedulePanel, { subscribeScheduleChanged, getLocaleService, view: 'settings' }),
            ),
          );
          disposeIcon = ctx.slots.inject('settings.section.icon', () =>
            ctx.slots.register(
              {
                name: 'settings.section.icon',
                id: SECTION_ID,
              },
              ({ size }) => h(CalendarIcon, { size }),
            ),
          );
        } catch (err) {
          disposeSection?.();
          disposeBundle?.();
          throw err;
        }

        ctx.effect?.(() => () => {
          disposeIcon?.();
          disposeSection?.();
          disposeBundle?.();
        });
      },
    };
  },
});
