---
name: supermesh-channel-wechat
description: 读写微信 ClawBot（iLink）私人单聊消息、引用上下文与媒体附件时用这个。
---

## 渠道特性与定位

微信渠道通过微信 ClawBot（iLink 协议）连接个人微信单聊，是面向本人的**私人单聊渠道**：

- 仅支持单聊（`wechat:dm:<userId>`），不支持群聊与群聊旁听。
- 无需配置黑白名单或管理员名单，开启渠道后发给机器人的每条消息都会直接进入处理流程。
- 微信单聊属于私人会话，Worker 只能读取分配给自身任务的微信话题，**不能读取非本任务的微信私聊（`wechat:dm:*`）**；Worker 不拥有任何渠道写工具。

## 读取上下文（`read_channel`）

消息里带着 `threadId` 与 `triggerId`；需要回溯上下文或查看引用原文时，用 `read_channel` 统一读取：

- `thread/<threadId>`（或直接传裸 `<threadId>`，例如 `wechat:dm:<userId>`）：默认 `view: "messages"` 返回按时间排列的历史消息；传 `view: "meta"` 返回话题元信息。
- `trigger/<triggerId>`（或裸 `<triggerId>`）：默认 `view: "meta"` 返回触发元信息；传 `view: "message"` / `"parent"` / `"root"` / `"around"` / `"messages"` 读取对应粒度的消息。
- 可选参数：`latest`（取最近 `limit` 条）、`pattern`（忽略大小写正则搜索）。

引用消息会在正文上方以 `> ` 引用块呈现。图片与其他加密媒体附件会由宿主经 AES-128-ECB 解密后落盘到本地上传目录，正文附带本地绝对路径，直接按本地文件读取。

## 回复与平台限制（`reply_channel` / `ask_user`）

- 对外回复统一调用 `reply_channel`（仅主编排与项目编排可调用，带目标 `triggerId`）；需要追问时主编排调用 `ask_user`。
- 微信回复依赖入站消息带回的 `context_token`（24 小时内有效），且连续主动推送受频率限制（约 7 条 / 5 分钟，超限返回 `ret=-2`）。因此回复应合并为简明完整的结论，避免拆成多条碎片消息连发。
- 若微信登录态失效（`ret=-14`），渠道会停止轮询并提示在 Supermesh 渠道页重新扫码登录。
