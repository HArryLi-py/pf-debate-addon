# PF Debate

Google Docs 编辑工具和外部 PF 辩论房间。文档功能在绑定脚本中运行。语音房页面由 GitHub Pages 托管，使用 Cloudflare Workers、SQLite Durable Objects 和 Agora。

## Google 文档

在目标文档的「扩展程序 → Apps Script」中使用 Code.gs（中文项目可保留「代码」名称）、Sidebar.html 和 Chat.html。本地 appsscript.json 列出必需权限。现有项目更新前备份并合并原有文件。本仓库旧的本机 clasp 配置指向其他脚本，请勿在仓库根目录直接 push。

重新加载文档，打开 PF Debate 侧边栏。选中文字或把光标放在段落中，使用标题、灰块或正文。标题和灰块进入大纲。设置可保存字号、语言和卡片位置。默认卡片目标为手建的 evidence cards 标签页（可嵌套），也可以选择当前标签页底部。卡片使用文档内共享编号，突出引文中第一次精确匹配的文字，并插入书签链接。没有光标时链接附在当前标签页底部。

文档聊天每 5 秒刷新，使用绑定脚本的文档属性。最近记录限制在 8500 字节以内，旧消息滚动移除。以前 Firebase 聊天历史不会自动迁移。只有需要使用外部房间时才需要下方服务。侧边栏连接测试会显示 Worker 可达性和证书配置状态。

## 语音房上线

Cloudflare Worker 通过 WebSocket 接收请求，邀请的 SHA-256 摘要用于选择房间。每条连接获得独立的随机身份。每个房间在 Durable Object 内同步更新状态。只有在席成员可以申请所在频道的短期 Agora 令牌。Firebase Spark 可保留，迁移后无需部署 Firebase Functions。原有数据库中的历史数据及其访问规则仍需由管理员管理。

1. 在 Agora 控制台停用泄露的证书，检查旧版公开签名服务的部署状态。新证书只填写在 Worker 的 AGORA_SIGNING_KEY 机密中。请勿提交到 Git。
2. 首次部署前，生成 24 字节以上的随机建房码，私下保存，将其 SHA-256 十六进制摘要写入 functions/wrangler.jsonc 的 OWNER_DIGEST。请勿提交建房码。再从仓库根目录安装依赖并部署。首次设置密钥可在 Cloudflare 控制台完成，也可以通过以下最后一条命令的隐藏输入填写。

```sh
npm ci --prefix functions
functions/node_modules/.bin/wrangler deploy --config functions/wrangler.jsonc
functions/node_modules/.bin/wrangler secret put AGORA_SIGNING_KEY --config functions/wrangler.jsonc
```

3. 核对 Audio.html 和 Sidebar.html 的 serviceURL 与部署地址。更新 GitHub Pages 上的 Audio.html 和 background5.jpeg，更新 Google 项目内的 Sidebar.html、Audio.html。若更换前端域名，更新 Worker 配置的 SITE_ORIGIN 及侧边栏链接。
4. /health 的 media 字段检查证书格式。实际通话需使用独立设备验证。使用随机邀请，开赛前核对所有参与者，监控服务用量。

## 比赛

文档默认使用随机房间码。也可以在侧边栏填写新的随机房间码。房间链接允许观众加入，避免公开传播。旧版房间与新版本隔离，首次进入新版需重新创建。

1. 组织者选择裁判，输入建房码，并为该房间设置至少 12 个字符的独立裁判口令。后续进入同一房间只用裁判口令。请勿共享建房码。
2. 裁判点击「队伍口令」，将正反方口令分别私发给本队两人。辩手选择空位并输入本队口令。观众无需队伍口令。只有裁判可以查看口令、重置比赛和授予控制权。
3. 全场麦限本阶段发言人及裁判，准备期间关闭全场麦和摄像头。队内频道按队伍和成员隔离。更换队员只更新本队频道。重置会清空聊天、辩题、权限、计时，释放其他席位，更换队伍口令，保留裁判口令。新一场若要更换观众范围，请另用新房间码。
4. 每 25 秒续期，意外断线后在上次续期的 90 秒内可凭当前页面的私有凭据恢复席位。恢复后重新手动开麦或打开摄像头。主动离开立即释放席位。语音连接出错会自动重试，也可点「重连语音」。每个房间最多 100 人，每分钟最多签发 240 个令牌，每条连接每分钟最多 16 个。实际用量仍需监控。

## 裁判 AI 弹窗

裁判点击「裁判 AI ↗」打开独立窗口，可拖至第二块屏幕。弹窗跟随主窗口的辩题、阶段、倒计时和发言状态。关闭弹窗不会结束 AI。可从任一窗口点「停止 AI」。主窗口必须保持打开。重置、离席和刷新会清空本地记录。

开启后全房可见提示，辩手逐人选择是否同意。只有裁判浏览器订阅的、已同意的辩手全场语音会进入转写，队内频道、准备时间、裁判和观众均排除。撤回后停止该席位后续采集，已有记录仍保留在本轮。重新启动需重新同意。裁判可以标注席位补充全场发言笔记。请遵守赛事关于 AI 使用和参与者同意的规定。

短句按停顿或约 11 秒分段。首次有内容后自动生成分析，后续有新内容时默认每 40 秒更新，也可手动刷新。弹窗右上角的「AI 设置」可调整输出语言、25/40/60 秒或仅手动更新、分析重点、主题与字号。选择手动时仍会转写。偏好保存在当前浏览器，不包含转写记录或同意状态。引用编号跳到相应转写或笔记。分析最多使用最近 250 段，并受请求长度限制。识别与判断可能出错，结合原发言复核。主窗口与 Worker 通过裁判私有请求调用 Cloudflare Workers AI 的 Whisper 和 Llama 模型，消耗账号额度。应用不把音频和分析写入房间数据库或广播给其他人。

## 验证

```sh
node --test tests/*.test.cjs
# 在本地 Wrangler 开发服务运行时测试多个 WebSocket 连接
node tests/cloudflare.cjs ws://127.0.0.1:8787 < ~/.config/pf-debate/room-owner.txt
# 配置本地测试证书后可添加 --test-media。仅向自己管理的服务提供建房码。
# 如已安装 Playwright 和 Google Chrome，另外执行离线浏览器回归
node tests/browser.cjs
```

单元测试使用模拟文档接口、受控时钟和实际房间事务逻辑。浏览器回归拦截网络并模拟设备。它们不能代替 Google Docs、Cloudflare 和 Agora 实际部署验收。schemas 是数据定义，spike 和 demo.html 用于早期实验。
