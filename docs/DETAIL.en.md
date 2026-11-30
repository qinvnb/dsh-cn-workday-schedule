# Chinese workday schedule (`dsh-cn-workday-schedule`)

Adds **Chinese statutory holiday and makeup-workday** scheduling to native DeepSeek Harness automation tasks. All date calculations and task advancements run deterministically on the Host side without relying on an LLM to edit schedules.

## Supported scheduling modes

- **Last day of each workweek (`workweek_last_day`)**: handles early holiday cutoffs (such as Dec 31 or the last day before Spring Festival) and weekend makeup workdays. A makeup Sunday directly preceding a Monday workday belongs to the next workweek.
- **First day of each workweek (`workweek_first_day`)**: Monday by default, or a makeup Sunday that directly precedes a Monday workday.
- **Every statutory workday (`every_workday`)**: Monday–Friday excluding statutory holidays, plus weekend makeup workdays.
- **Last statutory workday of each month (`month_last_workday`)**: the final Chinese statutory workday of each calendar month.

## How it works

1. Create a native task in **Automation tasks**, then open **Settings → Chinese workday schedule** (or this plugin's configuration panel) to bind a rule and local clock time (default `Asia/Shanghai`).
2. Binding aligns the native task's one-shot `rrule` (`COUNT=1`) to the exact next matching date.
3. After each delivery completes, the Host watcher listens for `schedule/changed` and automatically advances the task to the next matching date. Manually paused tasks are respected and never force-resumed.
4. After unbinding or disabling this plugin, the native task keeps its current one-shot `COUNT=1` schedule and stops auto-advancing; edit it in **Automation tasks** if you want a standard recurring rule.
5. Official 2026 and 2027 State Council calendars are bundled. Future years can be auto-fetched from `holiday-cn` and cached locally, or refreshed manually in Settings.

## Agent tool

The plugin also registers the `cn_workday_schedule` tool sharing the same Host service operations: query current workweek boundaries, preview upcoming trigger dates, bind/unbind tasks, reconcile now, and refresh holiday calendars.
