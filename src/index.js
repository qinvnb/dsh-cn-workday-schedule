import z from '@deepseek-ai/schemastery';
import { defineTool } from '@deepseek-ai/dsh-tools';
import {
  ChinaWorkdayCalendar,
  DEFAULT_TIME,
  DEFAULT_TIME_ZONE,
  RULE_MODES,
} from './calendar.js';
import { ROUTE_PREFIX, createHostHandler } from './http-handler.js';
import { CnWorkdayScheduleService, readVolatile } from './service.js';

export const name = 'cn-workday-schedule';

const PERIODIC_RECONCILE_MS = 6 * 60 * 60 * 1000;
const DEBOUNCE_SYNC_MS = 200;

const RuleConfigSchema = z.object({
  mode: z.union(RULE_MODES.map(m => z.const(m))).default('workweek_last_day'),
  time: z.string().default(DEFAULT_TIME),
  timeZone: z.string().default(DEFAULT_TIME_ZONE),
  enabled: z.boolean().default(true),
});

export const Config = z.object({
  rules: z.dict(RuleConfigSchema).default({}).volatile(),
  autoFetchHolidays: z.boolean().default(true).volatile(),
});

function renderJsonContent(_args, value) {
  return [{ type: 'text', text: JSON.stringify(value, null, 2) }];
}

export function apply(ctx, config) {
  const calendar = new ChinaWorkdayCalendar();
  let cachedRules = readVolatile(config?.rules, {});
  let cachedAutoFetch = Boolean(readVolatile(config?.autoFetchHolidays, true));

  const readRules = () => {
    const live = readVolatile(config?.rules, undefined);
    return live !== undefined ? live : cachedRules;
  };
  const readAutoFetch = () => {
    const live = readVolatile(config?.autoFetchHolidays, undefined);
    return live !== undefined ? Boolean(live) : cachedAutoFetch;
  };

  async function persistConfig(mutator) {
    const entry = ctx.fiber?.entry;
    const editor = ctx.get?.('configEditor');
    if (entry === undefined || editor === undefined || typeof editor.edit !== 'function') {
      throw new Error('Configuration cannot be persisted in this profile (configEditor unavailable).');
    }
    await editor.edit(entry, current => {
      const base = current && typeof current === 'object' ? current : {};
      return mutator(base);
    });
  }

  const service = new CnWorkdayScheduleService({
    calendar,
    getSchedule: () => ctx.get?.('schedule') ?? ctx.schedule ?? null,
    readRules,
    writeRules: async nextRules => {
      await persistConfig(base => ({ ...base, rules: nextRules }));
      cachedRules = nextRules;
    },
    readAutoFetch,
    writeAutoFetch: async nextValue => {
      await persistConfig(base => ({ ...base, autoFetchHolidays: Boolean(nextValue) }));
      cachedAutoFetch = Boolean(nextValue);
    },
    logger: ctx.logger ?? console,
  });

  // Use custom Web UI settings panel instead of auto-generated schema fields.
  ctx.inject(['settings'], child => {
    if (typeof child.settings?.configure === 'function') {
      child.effect(() => child.settings.configure({ auto: false }, ctx.fiber));
    }
  });

  // Host-side schedule watcher and auto-reconciler.
  ctx.inject(['schedule'], child => {
    let debounceTimer = null;
    const triggerSync = reason => {
      if (debounceTimer !== null) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        debounceTimer = null;
        service.requestAutoSync(reason).catch(err => {
          child.logger?.warn?.(`cn-workday-schedule: sync(${reason}) failed: ${String(err)}`);
        });
      }, DEBOUNCE_SYNC_MS);
    };

    const disposeChanged = child.on('schedule/changed', () => {
      triggerSync('schedule_changed');
    });

    const interval = setInterval(() => {
      service.requestAutoSync('periodic').catch(err => {
        child.logger?.warn?.(`cn-workday-schedule: periodic sync failed: ${String(err)}`);
      });
    }, PERIODIC_RECONCILE_MS);
    interval.unref?.();

    triggerSync('startup');

    child.effect(() => () => {
      if (debounceTimer !== null) clearTimeout(debounceTimer);
      clearInterval(interval);
      disposeChanged?.();
    });
  });

  // Authenticated, same-origin HTTP routes for the Web UI panel.
  ctx.inject(['webServer', 'connection'], child => {
    const server = child.get?.('webServer') ?? child.webServer;
    if (!server || typeof server.register !== 'function') return;
    const handler = createHostHandler(service, () => child.get('connection'));
    child.effect(() => server.register({
      kind: 'prefix',
      path: ROUTE_PREFIX,
      auth: 'required',
      handler,
    }));
  });

  // Agent-callable tool sharing the exact same Host service operations.
  ctx.inject(['tools'], child => {
    const tools = child.get?.('tools') ?? child.tools;
    if (!tools || typeof tools.register !== 'function') return;

    const tool = defineTool({
      name: 'cn_workday_schedule',
      description:
        'Manage Chinese statutory workday and workweek auto-advancing rules bound to native DSH scheduled tasks, '
        + 'and query Chinese workweek boundaries (with State Council holidays and makeup workdays).',
      parameters: {
        action: {
          type: 'string',
          required: true,
          enum: ['status', 'bind', 'unbind', 'preview', 'sync', 'refresh_holidays'],
          description:
            'status: inspect tasks, bindings, holiday cache, and current workweek; '
            + 'bind: attach a statutory workday rule to task_id and align its next trigger; '
            + 'unbind: remove rule from task_id; '
            + 'preview: preview upcoming trigger dates; '
            + 'sync: reconcile all bound tasks now; '
            + 'refresh_holidays: fetch official holiday-cn JSON and re-align bound tasks.',
        },
        task_id: {
          type: 'string',
          description: 'Native DSH schedule task id (required for bind and unbind).',
        },
        mode: {
          type: 'string',
          enum: [...RULE_MODES],
          description:
            'Rule mode for bind/preview: workweek_last_day (default), workweek_first_day, every_workday, or month_last_workday.',
        },
        time: {
          type: 'string',
          description: 'Local trigger clock time in HH:mm (default 19:00).',
        },
        time_zone: {
          type: 'string',
          description: 'IANA time zone (default Asia/Shanghai).',
        },
        enabled: {
          type: 'boolean',
          description: 'Enable or disable automatic advancing for this binding (default true).',
        },
        date: {
          type: 'string',
          description: 'Optional YYYY-MM-DD anchor date for status or preview.',
        },
        count: {
          type: 'integer',
          description: 'Number of upcoming occurrences to preview (1-24, default 6).',
        },
        year: {
          type: 'integer',
          description: 'Calendar year to fetch for refresh_holidays (defaults to current and next year).',
        },
      },
      output: {
        schema: { type: 'object', additionalProperties: true },
        render: renderJsonContent,
      },
      isConcurrencySafe: args => args?.action === 'status' || args?.action === 'preview',
      async execute(args) {
        switch (args.action) {
          case 'status':
            return service.getStatus({ date: args.date ?? null });
          case 'preview':
            return service.preview({
              mode: args.mode ?? 'workweek_last_day',
              time: args.time ?? DEFAULT_TIME,
              timeZone: args.time_zone ?? DEFAULT_TIME_ZONE,
              date: args.date ?? null,
              count: args.count ?? 6,
            });
          case 'bind':
            return service.bindTask(args.task_id, {
              mode: args.mode ?? 'workweek_last_day',
              time: args.time ?? DEFAULT_TIME,
              timeZone: args.time_zone ?? DEFAULT_TIME_ZONE,
              enabled: args.enabled ?? true,
            });
          case 'unbind':
            return service.unbindTask(args.task_id);
          case 'sync':
            return service.syncNow('agent_tool');
          case 'refresh_holidays':
            return service.refreshHolidays(args.year !== undefined ? [args.year] : []);
          default:
            return { ok: false, error: `Unknown action: ${String(args.action)}` };
        }
      },
    });

    child.effect(() => tools.register(tool));
  });
}
