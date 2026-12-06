# PF Debate

Google Docs 编辑工具和外部 PF 辩论房间。文档功能在绑定脚本中运行。语音房页面由 GitHub Pages 托管，使用 Cloudflare Workers、SQLite Durable Objects 和 Agora。

## Google 文档

在目标文档的「扩展程序 → Apps Script」中使用 Code.gs（中文项目可保留「代码」名称）、Sidebar.html 和 Chat.html。本地 appsscript.json 列出必需权限。现有项目更新前备份并合并原有文件。本仓库旧的本机 clasp 配置指向其他脚本，请勿在仓库根目录直接 push。

重新加载文档，打开 PF Debate 侧边栏。选中文字或把光标放在段落中，使用标题、灰块或正文。标题和灰块进入大纲。设置可保存字号、语言和卡片位置。默认卡片目标为手建的 evidence cards 标签页（可嵌套），也可以选择当前标签页底部。卡片使用文档内共享编号，突出引文中第一次精确匹配的文字，并插入书签链接。没有光标时链接附在当前标签页底部。

文档聊天每 5 秒刷新，使用绑定脚本的文档属性。最近记录限制在 8500 字节以内，旧消息滚动移除。以前 Firebase 聊天历史不会自动迁移。只有需要使用外部房间时才需要下方服务。侧边栏连接测试会显示 Worker 可达性和证书配置状态。

## 语音房上线

Cloudflare Worker 通过 WebSocket 接收请求，邀请的 SHA-256 摘要用于选择房间。每条连接获得独立的随机身份。每个房间在 Durable Object 内同步更新状态。只有在席成员可以申请所在频道的短期 Agora 令牌。Firebase Spark 可保留，迁移后无需部署 Firebase Functions。原有数据库中的历史数据及其访问规则仍需由管理员管理。

1. 在 Agora 控制台停用泄露的证书，检查旧版公开签名服务的部署状态。新证书只填写在 Worker 的 AGORA_CERTIFICATE 机密中。请勿提交到 Git。
2. 从仓库根目录安装依赖并部署。首次设置密钥可在 Cloudflare 控制台完成，也可以通过以下最后一条命令的隐藏输入填写。

```sh
npm ci --prefix functions
functions/node_modules/.bin/wrangler deploy --config functions/wrangler.jsonc
functions/node_modules/.bin/wrangler secret put AGORA_CERTIFICATE --config functions/wrangler.jsonc
```

3. 核对 Audio.html 和 Sidebar.html 的 serviceURL 与部署地址。更新 GitHub Pages 上的 Audio.html 和 background5.jpeg，更新 Google 项目内的 Sidebar.html、Audio.html。若更换前端域名，更新 Worker 配置的 SITE_ORIGIN 及侧边栏链接。
4. /health 的 media 字段检查证书格式。实际通话需使用独立设备验证。使用随机邀请，开赛前核对所有参与者，监控服务用量。

## 比赛

默认房间邀请由绑定脚本随机生成，使用链接片段传递。也可以输入双方约定的高强度随机房间码。每场新比赛建议使用新码。裁判应在分发邀请前先加入，自行设置至少 12 字符的独立裁判口令，后续重入使用同一口令。不要复用账号密码。未占用的辩手席位可由持有邀请的人认领，请核对席位再开始私聊。模拟四人仅补齐空位的显示。重置本轮会让其他人重新选座，保留辩题、聊天和裁判口令。

房间通过 WebSocket 广播状态，服务端处理席位、授权和计时。心跳每 25 秒续期，意外断开后席位最多保留约 90 秒，下次操作清理。裁判可以授权在席辩手控制计时。双方各有累计 3 分钟准备时间。阶段到零可重启或连续推进。准备时关闭全员麦，队内通话使用按队伍和成员隔离的频道。成员变化时重连会关闭本地采集，需要重新开麦。语音证书由 Worker 用于签发令牌。媒体服务不可用时，赛程和聊天仍可独立运行。

## 验证

```sh
node --test tests/*.test.cjs
# 在本地 Wrangler 开发服务运行时测试多个 WebSocket 连接
node tests/cloudflare.cjs ws://127.0.0.1:8787 --test-media
# 如已安装 Playwright 和 Google Chrome，另外执行离线浏览器回归
node tests/browser.cjs
```

单元测试使用模拟文档接口、受控时钟和实际房间事务逻辑。浏览器回归拦截网络并模拟设备。它们不能代替 Google Docs、Cloudflare 和 Agora 实际部署验收。schemas 是数据定义，spike 和 demo.html 用于早期实验。
