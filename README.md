# PF Debate

Google Docs 编辑工具和外部 PF 辩论房间。文档功能在绑定脚本中运行。语音房页面由 GitHub Pages 托管，依赖 Firebase 和 Agora。

## Google 文档

在目标文档的「扩展程序 → Apps Script」中使用 Code.gs（中文项目可保留「代码」名称）、Sidebar.html 和 Chat.html。本地 appsscript.json 列出必需权限。现有项目更新前备份并合并原有文件。本仓库旧的本机 clasp 配置指向其他脚本，请勿在仓库根目录直接 push。

重新加载文档，打开 PF Debate 侧边栏。选中文字或把光标放在段落中，使用标题、灰块或正文。标题和灰块进入大纲。设置可保存字号、语言和卡片位置。默认卡片目标为手建的 evidence cards 标签页（可嵌套），也可以选择当前标签页底部。卡片使用文档内共享编号，突出引文中第一次精确匹配的文字，并插入书签链接。没有光标时链接附在当前标签页底部。

文档聊天每 5 秒刷新，使用绑定脚本的文档属性。最近记录限制在 8500 字节以内，旧消息滚动移除。以前 Firebase 聊天历史不会自动迁移。只有需要使用外部房间时才需要下方服务。侧边栏的 Firebase 测试仅确认匿名认证和实时数据库连接。

## 语音房上线

1. 在 Agora 控制台轮换已经外泄的证书并撤销旧证书，核查异常用量。检查旧 Apps Script Web App 部署，停用不再需要的公开签名入口。更新编辑器源码不会自动撤销历史版本。禁止向 Git、网页、绑定脚本或聊天粘贴证书。
2. 在专用 Firebase 项目启用匿名认证、Realtime Database 和 Cloud Functions。启用计费或变更套餐前确认成本。当前配置使用 pf-debate 的默认数据库和默认函数区域。切换项目时同步修改 firebase-config.js 和 Sidebar.html 的测试配置。若更换 Agora 应用，同时更新 functions/index.js 的公开 App ID。
3. 使用 Node 22 安装依赖。在可信终端通过 Secret Manager 的隐藏输入保存新证书。先检查目标数据库是否还服务其他应用。仓库的规则会关闭旧 rooms、pfdebate、config 等全部旧路径，禁止客户端直写。备份并合并其他应用需要保留的规则，再执行部署。

```sh
npm ci --prefix functions
firebase functions:secrets:set AGORA_CERTIFICATE --project pf-debate
firebase deploy --project pf-debate --only database,functions:pfRoom,functions:pfMedia
```

4. 将 Audio.html、firebase-config.js、background5.jpeg 发布到同一个 HTTPS 目录。若更换 GitHub Pages 地址，同时修改 Sidebar.html。用两队、裁判、观众的独立浏览器会话测试换座、超时、断线和设备权限。正式使用前设置调用配额、监控和滥用防护。匿名登录不证明参赛者真实身份。不要公开分享房间邀请。

## 比赛

默认房间邀请由绑定脚本随机生成，使用链接片段传递。也可以输入双方约定的高强度随机房间码。每场新比赛建议使用新码。裁判应在分发邀请前先加入，自行设置至少 12 字符的独立裁判口令，后续重入使用同一口令。不要复用账号密码。未占用的辩手席位可由持有邀请的人认领，请核对席位再开始私聊。模拟四人仅补齐空位的显示。重置本轮会让其他人重新选座，保留辩题、聊天和裁判口令。

客户端只订阅所在房间的 view，服务端事务处理席位、授权和计时。心跳每 25 秒续期，意外断开后席位最多保留约 90 秒，下次操作清理。裁判可以授权在席辩手控制计时。双方各有累计 3 分钟准备时间。阶段到零可重启或连续推进。准备时关闭全员麦，队内通话使用按队伍和成员隔离的频道。成员变化时重连会关闭本地采集，需要重新开麦。证书只由 pfMedia 使用。若媒体服务不可用，pfRoom 仍可提供赛程和聊天。

## 验证

```sh
node --test tests/*.test.cjs
# 如已安装 Playwright 和 Google Chrome，另外执行离线浏览器回归
node tests/browser.cjs
```

单元测试使用模拟文档接口、受控时钟和实际房间事务逻辑。浏览器回归拦截网络并模拟设备。它们不能代替 Google Docs、Firebase 和 Agora 实际部署验收。schemas 是数据定义，spike 和 demo.html 用于早期实验。
