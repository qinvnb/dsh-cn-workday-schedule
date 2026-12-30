# Chinese Workday Schedule (`dsh-cn-workday-schedule`)

[中文](./README.md) | English

[![npm version](https://img.shields.io/npm/v/dsh-cn-workday-schedule)](https://www.npmjs.com/package/dsh-cn-workday-schedule)

A host-side scheduling plugin for DeepSeek Harness (DSH) that automatically advances native Automation tasks across **Chinese statutory holidays and weekend makeup workdays** (State Council holiday calendar). All date calculations and task rescheduling run deterministically on the DSH Host without relying on an LLM to edit schedules.

[Install](#installation) · [Updates and migration](#updates-and-migration) · [Offline installation](#offline-installation) · [Usage](#usage)

## Why This Plugin

DSH native Automation tasks support standard Cron and RFC 5545 `RRULE`, which cannot directly express China's dynamic holiday adjustments (early holiday cutoffs, weekend makeup workdays, or makeup Sundays rolling into the next workweek).

This plugin works alongside the native DSH scheduler: **the native scheduler continues to handle timing, session creation, offline catch-up, and delivery history, while this plugin computes and arms the exact next Chinese statutory trigger date for bound tasks.**

## Features

- **4 Chinese Statutory Scheduling Modes**:
  - `workweek_last_day` (**Last day of each workweek**): adapts automatically to early holiday cutoffs and weekend makeup workdays; a makeup Sunday directly preceding a Monday workday belongs to the next workweek.
  - `workweek_first_day` (**First day of each workweek**): Monday by default, or a makeup Sunday that directly precedes a Monday workday.
  - `every_workday` (**Every statutory workday**): Monday–Friday excluding statutory holidays, plus weekend makeup workdays.
  - `month_last_workday` (**Last statutory workday of each month**): the final Chinese statutory workday of each calendar month.
- **Deterministic Host-Side Auto-Advancing**:
  - Watches Host `schedule/changed` events (200ms debounce) and immediately advances a bound one-shot task to the next matching statutory date right after delivery — even if the agent turn later errors or times out.
  - Also reconciles idempotently on DSH startup, every 6 hours, and on manual sync or holiday refresh.
  - **Respects manual pause**: tasks paused in **Automation tasks** are never force-resumed.
- **Bundled + Auto-Updating Holiday Calendars**:
  - Bundles official **2026 (39 entries)** and **2027 (34 entries)** State Council holiday and makeup-workday data.
  - Automatically (or manually from Settings) fetches uncached years from `holiday-cn` and stores them under `$DSH_HOME/plugins/dsh-cn-workday-schedule/holidays/`. Falls back cleanly to standard Monday–Friday rules when offline or when a future year has not been announced yet.
  - Aligned tasks earlier in the year can finish syncing while next year's calendar downloads. For year-end workweeks or task edits, the plugin waits for the relevant downloads and checks the task again. Settings shows the available data immediately and refreshes once when the downloads finish.
- **Settings UI + Shared Agent Tool**:
  - **Web UI**: available in **Settings → Chinese workday schedule** and the plugin configuration view. Shows today's workday/holiday status, current workweek boundaries, calendar readiness, rule binding controls, live 5-occurrence preview (with holiday cutoff / makeup-day badges), stale-binding cleanup, manual sync, and holiday refresh (Chinese & English UI).
  - **Agent tool (`cn_workday_schedule`)**: shares the same Host service methods with 6 actions (`status`, `bind`, `unbind`, `preview`, `sync`, `refresh_holidays`), allowing scheduled workflows (such as weekly reports) to query exact Chinese workweek start/end dates directly.

## Installation

Requires **Node.js 22 or later**.

### Install from npm (recommended)

In DSH, open **Plugins → Add plugin**, enter [`dsh-cn-workday-schedule`](https://www.npmjs.com/package/dsh-cn-workday-schedule), then install and enable the plugin. Open **Settings → Chinese workday schedule** to bind an existing automation task.

If you prefer the command line, choose the command for your environment.

**Desktop**

Launch the app once to initialize its profile. Use the `dsh` command bundled with Desktop. You can install or repair it from **Manage dsh Command…** in the app menu. Quit the app completely before running the command, then reopen it.

```sh
dsh plugin --profile desktop add dsh-cn-workday-schedule
```

**Web**

```sh
dsh plugin --profile web add dsh-cn-workday-schedule
```

### Updates and migration

Run the `@latest` command for the profile where you installed the plugin. This updates it to the latest npm release. If you installed a local `.tgz`, the same command switches the plugin to npm without an uninstall. Keep the old file until you verify the new version in DSH’s plugin list.

**Desktop** (quit the app first)

```sh
dsh plugin --profile desktop add dsh-cn-workday-schedule@latest
```

**Web**

```sh
dsh plugin --profile web add dsh-cn-workday-schedule@latest
```

### Offline installation

Download `dsh-cn-workday-schedule-<version>.tgz` from **Assets** on the [latest GitHub release](https://github.com/qinvnb/dsh-cn-workday-schedule/releases/latest). Save it in a permanent location on the target machine. Enter its absolute path in **Plugins → Add plugin** and keep the file in place after installation.

For Web, you can also use the CLI. Replace the example path with the absolute path to the downloaded file.

```sh
dsh plugin --profile web add "/absolute/path/to/dsh-cn-workday-schedule-<version>.tgz"
```

### Install from source

This plugin uses native ESM and needs no build step. Enter `github:qinvnb/dsh-cn-workday-schedule` or a local source directory in **Add plugin**. For Web, you can also run `dsh plugin --profile web add github:qinvnb/dsh-cn-workday-schedule`.

## Usage

1. Create a native task in **Automation tasks** (with any future time).
2. Open **Settings → Chinese workday schedule**, locate the task, and click **Configure workday rule**.
3. Pick a scheduling mode and local clock time (default `Asia/Shanghai`), review the next 5 trigger dates preview, and click **Bind & activate**.
4. You can also ask the agent to call `cn_workday_schedule` directly to inspect status, preview upcoming dates, bind/unbind tasks, or refresh holiday data.

### Example: Weekly Report During a Make-Up Workweek

Bind a weekly report to **Last day of each workweek** (`workweek_last_day`) at **19:00 (Asia/Shanghai)**. After China's 2026 National Day holiday, the workweek runs from **Thursday, October 8 through Saturday, October 10**, a make-up workday. The preview schedules the report for **October 10 at 19:00**. A fixed Friday Cron would run it on October 9.

Preview this occurrence with `cn_workday_schedule`.

```json
{"action":"preview","mode":"workweek_last_day","time":"19:00","time_zone":"Asia/Shanghai","date":"2026-10-08","count":1}
```

### `cn_workday_schedule` Tool Actions

| `action` | Description | Key Parameters |
| :--- | :--- | :--- |
| `status` | Inspect today's workday/holiday status, active workweek boundaries, cached years, and task bindings | `date` (optional `YYYY-MM-DD`) |
| `preview` | Preview the next 1–24 exact trigger dates for a rule | `mode`, `time`, `time_zone`, `date`, `count` |
| `bind` | Attach a statutory workday rule to a native task and align its next trigger | `task_id` (required), `mode`, `time`, `time_zone`, `enabled` |
| `unbind` | Remove auto-advancing binding from a task | `task_id` (required) |
| `sync` | Reconcile all bound tasks immediately | none |
| `refresh_holidays` | Fetch official `holiday-cn` JSON (default: current & next year) and re-align bound tasks | `year` (optional integer) |

## Behavior Notes & Limitations

- **Native UI shows "Once"**: bound tasks use a precise one-shot `RRULE:FREQ=DAILY;COUNT=1` that the Host advances immediately after each delivery (zero idle wakeups). View the recurring rule and next 5 dates in **Settings → Chinese workday schedule**.
- **After unbinding or disabling**: the native task retains its current one-shot `COUNT=1` rule and stops auto-advancing. Edit it in **Automation tasks** if you want a standard recurring schedule.
- **Storage**. DSH's `configEditor` persists bindings as volatile plugin settings. Fetched holiday calendars are cached in `$DSH_HOME/plugins/dsh-cn-workday-schedule/holidays/`.
- **Settings authentication**. On DSH 0.4.0-rc.1, the plugin uses the session authenticated by the Host router. Older hosts continue to authenticate requests through `connection.requestRejection`. Write operations also check the request origin.

## Testing

```sh
node --test tests/*.test.mjs
```

## License

[MIT License](./LICENSE)
