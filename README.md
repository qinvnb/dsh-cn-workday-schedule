# 中国法定工作日定时增强 (`dsh-cn-workday-schedule`)

中文 | [English](./README.en.md)

[![npm 版本](https://img.shields.io/npm/v/dsh-cn-workday-schedule)](https://www.npmjs.com/package/dsh-cn-workday-schedule)

为 DeepSeek Harness（DSH）原生自动化任务提供**中国法定节假日与周末调休补班**调度能力的宿主机插件。所有日期计算与触发时间推进均在 DSH Host 侧以确定性代码完成，不依赖大模型在提示词中手动修改定时任务。

[安装](#安装) · [更新与迁移](#更新与迁移) · [离线安装](#离线安装) · [使用说明](#使用说明)

## 解决什么问题

DSH 原生自动化任务支持标准 Cron 与 RFC 5545 `RRULE`，但无法直接表达随国务院放假安排动态变化的中国法定工作日与工作周边界（例如节前提前放假、周末调休补班、周日补班并入下一工作周等）。

本插件以伴生托管的方式与 DSH 原生调度器协作：**原生调度器继续负责准点触发、会话创建、离线补发与历史记录，本插件仅替已绑定的任务接管“计算并预约下一个中国法定触发日”**。

## 核心功能

- **4 种中国法定调度模式**：
  - `workweek_last_day`（**每个工作周最后一天**）：自动适配节前提前放假与周末调休补班；当周日为调休补班且紧接周一工作日时，归入下一工作周。
  - `workweek_first_day`（**每个工作周第一天**）：默认为周一；若周日为调休补班且紧接周一工作日，则以该周日作为工作周第一天。
  - `every_workday`（**每个中国法定工作日**）：周一至周五扣除法定节假日，加上周末调休补班日。
  - `month_last_workday`（**每月最后一个法定工作日**）：每个自然月的最后一个中国法定工作日。
- **宿主机确定性自动推进**：
  - 监听 Host 侧 `schedule/changed` 事件（200ms 防抖），在托管任务投递完成的瞬间立即推进至下一个中国法定触发日；即使后续 Agent 执行报错或超时也不会断链。
  - 同时在 DSH 启动时、每 6 小时后台巡检时以及手动触发对账/刷新节假日表时自动幂等对齐。
  - **尊重手动暂停**：在原生「自动化任务」中暂停任务后，插件不会强行恢复运行。
- **内置 + 自动更新国务院节假日数据**：
  - 内置 **2026 年（39 条）** 与 **2027 年（34 条）** 官方节假日与调休安排。
  - 进入未缓存年份时可自动（或在设置页手动）从 `holiday-cn` 拉取对应年份 JSON 并缓存至 `$DSH_HOME/plugins/dsh-cn-workday-schedule/holidays/`；离线或尚未公布时自动回退至标准周一至周五规则。
  - 已对齐的年内任务可以在后台下载下一年日历时完成对账。涉及年末工作周或需要改写任务时，插件会等待相关下载结束，再核对任务状态。设置页先显示现有数据，下载结束后自动更新一次。
- **可视化设置页 + 同源 Agent 工具**：
  - **Web UI 入口**：**设置 → 中国工作日定时** 以及 **插件管理 → 中国法定工作日定时增强**，支持查看今日节假日/工作周状态、绑定/编辑/解绑原生自动化任务、实时预览接下来 5 次精确触发日期（带节假日前最后工作日与调休补班标注）、清理失效绑定、立即同步对账与刷新节假日表（中英文双语自适应）。
  - **Agent 工具 `cn_workday_schedule`**：与 Web UI 共用同一套 Host 服务逻辑，支持 `status`、`bind`、`unbind`、`preview`、`sync`、`refresh_holidays` 六个操作，方便周报等自动化任务直接查询当前中国法定工作周起止日期。

## 安装

需要 **Node.js 22 或更高版本**。

### 通过 npm 安装（推荐）

在 DSH 的 **插件 → 添加插件** 中输入 [`dsh-cn-workday-schedule`](https://www.npmjs.com/package/dsh-cn-workday-schedule)，安装并启用。打开 **设置 → 中国工作日定时**，即可绑定已有的自动化任务。

如果使用命令行，请按运行环境选择下面的一条命令。

**桌面端**

先启动一次桌面应用以初始化配置。请使用桌面版自带的 `dsh` 命令，可在应用菜单的「管理 dsh 命令…」中安装或修复。执行命令前完全退出应用，完成后重新打开。

```sh
dsh plugin --profile desktop add dsh-cn-workday-schedule
```

**Web 端**

```sh
dsh plugin --profile web add dsh-cn-workday-schedule
```

### 更新与迁移

在原来的安装环境中运行对应的 `@latest` 命令，即可更新到 npm 最新版。如果之前通过本地 `.tgz` 安装，这条命令也会将安装来源切换到 npm，无需先卸载。确认 DSH 显示新版本且插件可用前，请保留旧安装包。

**桌面端**（先完全退出应用）

```sh
dsh plugin --profile desktop add dsh-cn-workday-schedule@latest
```

**Web 端**

```sh
dsh plugin --profile web add dsh-cn-workday-schedule@latest
```

### 离线安装

从 [最新 GitHub Release](https://github.com/qinvnb/dsh-cn-workday-schedule/releases/latest) 的 **Assets** 下载 `dsh-cn-workday-schedule-<version>.tgz`，将文件放到目标机器的固定位置。在 **插件 → 添加插件** 中输入文件的绝对路径，安装后保留该文件。

Web 端也可使用命令行，将示例路径替换为实际文件的绝对路径。

```sh
dsh plugin --profile web add "/absolute/path/to/dsh-cn-workday-schedule-<version>.tgz"
```

### 从源码安装

本插件使用原生 ESM，无需构建。可在 **添加插件** 中输入 `github:qinvnb/dsh-cn-workday-schedule` 或本地源码目录。Web 端也可运行 `dsh plugin --profile web add github:qinvnb/dsh-cn-workday-schedule`。

## 使用说明

1. 先在 DSH 左侧 **自动化任务** 中创建一条原生任务（任意未来触发时间均可）。
2. 打开 **设置 → 中国工作日定时**，在任务列表中找到该任务，点击 **配置中国工作日规则**。
3. 选择调度模式与触发时刻（默认 `Asia/Shanghai`），确认下方的「接下来 5 次精确触发预览」，点击 **绑定并生效**。
4. 也可在任意对话中直接让 Agent 调用 `cn_workday_schedule` 工具完成查询、预览、绑定或解绑。

### 示例：调休周的周报

把周报任务绑定到 **每个工作周最后一天**（`workweek_last_day`），时间设为 **19:00（Asia/Shanghai）**。以 2026 年国庆节后的工作周为例，该周为 **10 月 8 日（周四）至 10 月 10 日（周六补班）**。预览会把这周的周报排到 **10 月 10 日 19:00**。简单的每周五 Cron 会在 10 月 9 日触发。

用 `cn_workday_schedule` 查看这天的预览：

```json
{"action":"preview","mode":"workweek_last_day","time":"19:00","time_zone":"Asia/Shanghai","date":"2026-10-08","count":1}
```

### `cn_workday_schedule` 工具操作一览

| `action` | 说明 | 主要参数 |
| :--- | :--- | :--- |
| `status` | 查询今日工作日/节假日状态、当前工作周起止日期、年份缓存与所有任务绑定 | `date`（可选 `YYYY-MM-DD`） |
| `preview` | 预览指定规则接下来 1–24 次精确触发日期 | `mode`、`time`、`time_zone`、`date`、`count` |
| `bind` | 为指定原生任务绑定规则并立即对齐下次触发时间 | `task_id`（必填）、`mode`、`time`、`time_zone`、`enabled` |
| `unbind` | 解除指定任务的托管绑定 | `task_id`（必填） |
| `sync` | 立即对账并同步全部托管任务 | 无 |
| `refresh_holidays` | 联网刷新指定年份（默认今明两年）的 `holiday-cn` 日历并重新对账 | `year`（可选整数） |

## 行为边界与注意事项

- **原生页面显示「仅一次」属正常现象**：插件通过将托管任务设为单次精确 `RRULE:FREQ=DAILY;COUNT=1` 并在每次投递后自动接力推进来实现中国法定周期，平时零唤醒；真正的循环托管状态可在 **设置 → 中国工作日定时** 查看。
- **解除托管或停用插件后**：原生任务会保留当前的一次性 `COUNT=1` 触发规则且不再自动推进；如需改回常规固定循环，可在 **自动化任务** 中直接修改。
- **配置与数据存储**。DSH 原生 `configEditor` 将任务绑定规则保存为插件 volatile 配置。联网拉取的年份日历保存在 `$DSH_HOME/plugins/dsh-cn-workday-schedule/holidays/`。
- **设置页认证**。在 DSH 0.4.0-rc.1 中，插件使用宿主路由已验证的会话。旧版宿主仍通过 `connection.requestRejection` 认证。写操作还会检查请求来源。

## 测试

```sh
node --test tests/*.test.mjs
```

## 许可

[MIT License](./LICENSE)
