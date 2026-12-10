# Qoder 聊天历史

在 **Qoder CN IDE** 左侧快速找到、整理并打开你的 AI 聊天记录。

原生 Chat 在右侧，会话一多就难翻。本扩展把本地聊天历史整理成左侧时间线：可搜索、可置顶、可归档，一点即可回到对话。

数据只读本机，不上传、不联网。

---

## 界面预览

### 左侧聊天历史时间线

按「过去 7 天 / 过去 30 天 / 更早」分组浏览全部会话，支持搜索与新建对话。

![左侧聊天历史时间线](https://raw.githubusercontent.com/wangsiyuan0215/qoder-chat-history/main/media/screenshots/01-sidebar-timeline.png)

### 从 Activity Bar 一键打开

点击左侧历史图标即可展开侧边栏，与资源管理器、搜索等入口并列，随时查看最近会话。

![Activity Bar 入口](https://raw.githubusercontent.com/wangsiyuan0215/qoder-chat-history/main/media/screenshots/02-activity-bar.png)

### 与右侧 Qoder Chat 配合使用

左侧管历史与找回，右侧继续深度对话；两边互不抢位，工作流更顺畅。

![与 Qoder Chat 并用](https://raw.githubusercontent.com/wangsiyuan0215/qoder-chat-history/main/media/screenshots/03-with-qoder-chat.png)

---

## 背景

在 Qoder 里长时间编码后，聊天记录会快速堆积。右侧 Chat 适合「正在聊」，但不适合「找上周那次」。

本扩展补上这一环：把散落在本地的会话变成可浏览的目录，让历史成为可复用的工作记忆，而不是一次性对话。

---

## 功能

- **时间线分组**  
  置顶 · 今天 · 过去 7 天 · 过去 30 天 · 更早 · 已归档，长列表也能快速定位。

- **搜索**  
  按标题关键词过滤会话，马上找到目标对话。

- **置顶与归档**  
  重要会话钉在顶部；暂不需要的收入归档区，互不干扰。

- **一键打开**  
  单击尝试恢复到原对话；按住 `⌥/Alt` 再单击可预览完整记录。

- **悬停摘要**  
  鼠标停在条目上，可快速扫一眼最近一轮内容，无需整页打开。

- **运行状态提示**  
  列表会提示会话大致处于进行中或已结束，方便辨认当前活跃对话。

- **键盘操作**  
  `Cmd/Ctrl+Shift+H` 开关侧边栏；方向键在「新建 / 搜索 / 会话」间移动，`Enter` 打开。

- **跟随 IDE**  
  界面语言与主题色跟随 Qoder CN IDE，中英文环境均可使用。

---

## 使用提示

| 操作              | 说明                             |
| ----------------- | -------------------------------- |
| 打开 / 关闭侧边栏 | `Cmd/Ctrl+Shift+H`               |
| 恢复会话          | 单击条目，或选中后按 `Enter`     |
| 预览原文          | `⌥/Alt` + 单击                   |
| 置顶 / 归档       | 悬停条目后，点左侧钉选或右侧归档 |

---

## 说明

- 仅读取本机 Qoder 聊天记录，不会修改或上传内容。
- 恢复会话依赖 IDE 能力，不同版本表现可能略有差异；若无法直接恢复，可使用预览或复制继续提示。
- 「进行中 / 已结束」为列表辅助提示，供浏览参考。

---

## 更新记录

### 1.3.14 — 2026-12-10

- 新增德语、法语、俄语界面与扩展清单文案。
- 通过 GitHub Actions + Marketplace Trusted Publishing（OIDC）发版。
