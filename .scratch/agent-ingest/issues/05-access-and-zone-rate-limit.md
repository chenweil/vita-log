# 05：Cloudflare Access 接入与平台限流取证

**What to build:** 让 ingest 端点在 Cloudflare 部署下真正可达：为该路径配置 Access Service Token 策略（不开 bypass），补一条平台层 zone 限流规则，并取得两类命中证据。

**Blocked by:** 02, 03, 04, 06

**Status:** ready-for-agent

- [ ] **Access Service Token 策略覆盖 ingest 路径**：为本人创建 Service Token，并在相应 Access Application 配置 **Service Auth** 策略，使 `POST /api/ingest` 可达应用层。沿用运维 CLI 已有的同款路径（`server/d1-backup-transport.ts` 的 `accessClientId` / `accessClientSecret`），凭据只随请求头发送，不落 Cookie jar。
- [ ] **不开 Access bypass**：不为此路径配置 bypass 规则。bypass 等于在部署阶段的"封闭全部入口"上开一个洞，且该洞对全站生效。
- [ ] **平台层 zone 限流规则**：为 `POST /api/ingest` 配置按来源 IP 的限流规则，与 login / snapshot / migrate / restore / backup 同级（见 `docs/cloudflare-cutover.md` 的规则表）。应用内的令牌维度预算是第二层，不是替代。
- [ ] **取证：Access 缺失时的响应形态**。不带 Access 凭据请求 ingest，应得到 Access 挑战页而非应用层 JSON。**该事实必须记录在票据中**，避免日后把隔离拦截误判为应用缺陷。
- [ ] **排障分层**：“完全未配置 Access”、“Service Token 过期”、“Service Token 凭据错误”三种情况在响应上**不可区分**——都是挑战页。排障时靠**观察请求是否携带了正确的 `CF-Access-Client-*` 头**来分层：头都没带是配置缺失；头带了但仍被挑战，是凭据过期或错误。这个区分必须写进运维说明，否则每次凭据轮换后都会误判。
- [ ] **取证：zone 规则命中**。记录规则 ID 与安全事件；验证多连接或换令牌不能绕过平台预算。
- [ ] **取证：0003 迁移后审计表仍接受五值 result**。在远端 D1 应用 `functions/migrations/0003_ingest_operation.sql` 后，走"未初始化"与"未知"两条分支的保存不因约束失败而整批回滚。
- [ ] **取证：端到端真实推送**。iPhone 快捷指令与 Agent 各实际推一次，核对看板数值、版本推进次数（批量只推进一次）、响应回执字段、`source` 字段，以及`note` **未被服务端写入**（本人备注不被改写）。

## Comments

### 与既有部署流程的关系

- 本票是 `docs/cloudflare-cutover.md` 流程的增量：阶段 4（访问隔离）已要求"封闭全部入口"，本票为其补上 ingest 这一条例外路径的**受控**接入方式，并补上规则表里原本没有的 ingest 行。
- 凭据轮换涉及三处同步：Cloudflare Access 的 Service Token、Cloudflare Secret 的令牌摘要、以及客户端（快捷指令与 Agent 配置）里的明文令牌与 Access 凭据。任一处未更新，客户端会拿到挑战页或 401。

### 边界

- 配置与操作由本人在 Cloudflare 控制台执行，Agent 不代填真实凭据；Agent 负责给出确切的配置步骤与验证方法，并核对结果。
- 本票不涉及"为 ingest 开 bypass"这一选项——该选项已被 ADR-0003 明确否决。
