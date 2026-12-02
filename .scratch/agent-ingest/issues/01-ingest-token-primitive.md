# 01：机器令牌原语与离线预置

**What to build:** 为机器写入通道提供独立凭据原语：部署 Secret 预置、只存 SHA-256 摘要的令牌存储、常量时间比对、独立限流预算，以及一条不开放公网初始化的离线运维命令。本票只交付凭据原语，不交付 ingest 写入路由。

**Blocked by:** None (can start immediately)

**Status:** ready-for-agent

- [ ] 机器令牌以部署 Secret `VITA_LOG_INGEST_TOKEN` 承载，**Secret 里放的是 SHA-256 摘要，不是明文**；服务端任何时候都不持有可用令牌，只做摘要比对。令牌明文不落库、不进仓库、不进构建产物、不进日志。
- [ ] 令牌比对使用常量时间比较，与 `functions/_lib/password.ts` 的既有比较原语保持同一实现来源，不另写一份。
- [ ] **先把 `constantTimeEqual` 导出或加 `compareDigests` 包装**（当前 `functions/_lib/password.ts:222` 是模块私有函数，无 `export`）。不先做这一步，实现时容易顺手复制一份，反而违背本条自己定的规矩。
- [ ] 提供离线运维命令预置/轮换令牌（形如 `npm run owner -- ingest-token`），沿用 `server/owner-cli.ts` 的既有约定：秘密只从环境变量或标准输入读取，不接受命令行参数。
- [ ] **运维命令必须一次输出两样东西**：**明文令牌**（粘进快捷指令与 Agent 的本地配置）+ **摘要**（粘进 Cloudflare Secret）。只给摘要则本人无法配置设备；只给明文则 Secret 不再是摘要。两者缺一不可。
- [ ] 公网不开放任何令牌注册、重置或自助初始化接口；既有 `tests/bootstrap-closure.test.ts` 的封闭性断言继续通过。
- [ ] **类型接缝**：`functions/_lib/api.ts:60` 的 env 类型 `OwnerEnv & { VITA_LOG_DB? }` 需容纳新 Secret；`functions/_lib/owner-credentials.ts:13` 的 `OwnerEnv` 需新增 `VITA_LOG_INGEST_TOKEN` 字段（可选），使 env 类型有名字而非在各处拼写。
- [ ] ingest 限流使用独立预算（按令牌摘要 + 来源地址），不占用登录预算与网页写预算（既有 `functions/_lib/rate-limit.ts` 的 10 次/60 秒与 120 次/60 秒不受影响）。
- [ ] 令牌撤销立即生效：撤销后携带该令牌的请求被拒，且不影响网页登录会话。
- [ ] 测试覆盖：令牌缺失被拒、错误令牌被拒、已撤销令牌被拒、正确令牌通过、限流按令牌与地址两维生效且与网页预算互不干扰、令牌明文不进入源码与构建产物。

## Comments

### 边界

- 本票不交付 `POST /api/ingest` 路由本身，只交付它依赖的凭据原语与运维命令。路由归 02。
- 令牌格式与存储形态沿用 `functions/_lib/owner-credentials.ts` 与 `functions/_lib/session.ts` 的既有做法（部署 Secret 承载、服务端只存摘要），不引入新的凭据体系。
- 与本人密码的区别要写进代码注释：本人密码防"别人冒充我"，机器令牌防"别人拿到我的设备"，两者是不同威胁模型，因此轮换互不牵连。
