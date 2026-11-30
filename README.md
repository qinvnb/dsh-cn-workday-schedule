# dsh-cn-workday-schedule

中国法定工作日与工作周定时增强插件（DeepSeek Harness）。  
Chinese statutory workday & workweek scheduler plugin for DeepSeek Harness (DSH).

## 核心能力

DSH 原生自动化任务支持标准 Cron 与 RFC 5545 `RRULE`，但无法直接表达包含**国务院法定节假日**与**周末调休补班**的中国工作周/工作日周期。本插件在 DSH 宿主机（Host）侧托管你选定的原生自动化任务，在每次投递完成后以纯确定性逻辑自动将其推进至下一个中国法定触发日，完全不依赖大模型手动改定时。

- **4 种中国法定调度模式**：
  - `workweek_last_day`：每个工作周最后一天（自动处理节前提前放假与周末调休补班；周日补班且紧接周一工作日时归入下一工作周）
  - `workweek_first_day`：每个工作周第一天
  - `every_workday`：每个中国法定工作日
  - `month_last_workday`：每月最后一个中国法定工作日
- **内置 + 在线自动更新节假日表**：内置 2026、2027 年国务院节假日及调休数据，进入未缓存年份时支持自动从 `holiday-cn` 拉取并缓存到本地。
- **尊重手动暂停**：在原生「自动化任务」中暂停任务后，插件不会强行恢复。
- **可视化设置页 + 同源代理工具**：
  - Web UI 入口：**设置 → 中国工作日定时** / **插件 → 中国法定工作日定时增强**，支持可视化绑定、未来 5 次触发日实时预览（含节假日/补班标注）、立即对账与刷新节假日表；
  - Agent 工具：`cn_workday_schedule`（支持 `status` / `bind` / `unbind` / `preview` / `sync` / `refresh_holidays`），与 Web UI 共用同一套 Host 服务逻辑。

## 安装方式

在 DeepSeek Harness 中打开 **设置 → 插件 → 添加插件**，输入本仓库地址或本地目录路径即可安装启用。

## 本地测试

```bash
node --test tests/*.test.mjs
```

## License

[MIT](./LICENSE)
