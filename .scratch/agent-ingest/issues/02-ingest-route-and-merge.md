# 02：ingest 写入路由与服务端自然键合并

**What to build:** 交付 `POST /api/ingest`：认证后接受增量记录，由服务端读取当前快照、按自然键合并（同键覆盖）、再走既有版本化写入路径落库。客户端不接触整份快照。

**Blocked by:** 01, 06

**Status:** ready-for-agent

- [ ] **输入上限收紧**：既有 `readJsonBody` 默认 5 MiB（`functions/_lib/api.ts:111`）对 ingest 过大——摄入的是数十条记录，不是整份快照。ingest 使用 **256 KiB** 请求体上限，并限制**单批最多 500 条记录**，超出即拒绝整批。
- [ ] `POST /api/ingest` 接受 `{ source, records[] }`，每条记录带 `kind` 与该类型业务字段；响应为 no-store，错误码沿用既有五码集合（`unauthorized` / `version-conflict` / `validation-failed` / `database-unavailable` / `migration-conflict`），不新增第六码。
- [ ] 认证走 `Authorization: Bearer <机器令牌>`；本路由**不做同源校验也不读 Cookie**，改用令牌不可伪造作为授权边界，且不返回任何 `Access-Control-*` 头。
- [ ] 合并在服务端完成，客户端不提交整份快照，也不提交 expectedVersion；合并后复用既有 `commitHealthState`（`functions/_lib/d1-store.ts`），版本 CAS、`saved_at`、审计写入语义与网页保存完全一致。
- [ ] 自然键按类型定义：步数/体重/围度为 `(kind, date)`，饮食为 `(kind, date, meal, food)`，打卡为 `(kind, date, type, item)`；同键覆盖，新值替换旧值。
- [ ] 覆盖时保留原记录 `id` 与 `createdAt`，只更新业务值与 `updatedAt`；因此同一条记录在网页里仍是同一条，编辑入口不漂移。
- [ ] **新建记录的 `id` 与时间戳由服务端生成**：`id` 用既有 `createId(prefix)` 形式，`createdAt`/`updatedAt` 用服务端时钟。**不生成则整批会被 `normalizeSnapshot` 拒掉**（`id` 与两个时间戳都是必填）。
- [ ] **数值型三类（步数、体重、围度）重推幂等**：同一自然键重复提交不产生第二条记录。
- [ ] **饮食的幂等由客户端负责**：Agent 每次识别生成一个 `clientRef`（uuid）随记录提交，服务端按 `clientRef` 去重。同一次识别的重推命中同一条，不产生第二条。**不承诺跨措辞变体的服务端去重**——文本键会漂移（“鸡胸肉沙拉”与“鸡胸肉 沙拉”），服务端无从判断二者是否同一次进食。
- [ ] **`clientRef` 必须落库才有意义**（依赖 06）：归一化器逐字段重建记录（`src/domain.ts:264`），字段表里没有的键会被**静默丢弃**。若 `clientRef` 只在请求里路过，合并当次有效、落库即丢，下次推送认不出旧记录，去重失效。
- [ ] **匹配顺序：先 `clientRef`，后自然键**。`clientRef` 命中即更新该条（保留其 `id` 与 `createdAt`）；未命中再按自然键判断新建或覆盖。**顺序不能反**——先按自然键覆盖的话，重推会新建一条文本相同但 `clientRef` 不同的记录，恰好是本条要防的翻倍。
- [ ] 批量提交只推进一次版本：一批 N 条记录 = 一次合并 = 一次写入 = 一次版本推进。
- [ ] 服务端内部冲突重试必须重新读取快照再重新合并，不得盲目重试旧的合并结果；重试上限有界，耗尽后返回 `version-conflict`。
- [ ] **响应体是契约**：`{ version, savedAt, created, updated, unchanged, skipped[] }`。`skipped[]` 逐条说明为何该记录未写入（同名手改保留、必填字段缺失等）。Agent 需要可核对的回执，不能只拿到一个版本号。
- [ ] **同名手改不被静默覆盖**：若目标自然键上的现有记录的 `source` 与本次写入的 `source` **不同**（它是本人手写的，或来自另一个客户端），则**跳过该条**并在响应 `skipped[]` 中报告，不静默覆盖。现有记录的 `source` 为空（本人手写）时，与任何机器写入都算不同来源。
  - 判定依据是**独立字段 `source`**，不是时间戳比较——`updatedAt <= createdAt` 不可靠：网页保存时 `prepareVersionedState` 会刷新 `updatedAt`，因此“本人没动过”与“本人动过但值相同”在时间戳上无法区分。
  - 同一客户端重复推送同一自然键时 `source` 相同，走正常覆盖。
- [ ] **no-op 短路**：合并后若结果与当前快照逐字段相同，**直接返回当前版本且不写库**，不推进版本。体重与围度白天重复推送不应让网页编辑器一直拿到 409。
  - **逐字段比较包含 `clientRef` 与 `source`**：同一客户端重复推送同一自然键时这两个字段相同，才能判为 no-op。若客户端每次生成新 `clientRef`，则每次推送都会推进版本——**`clientRef` 必须对同一次识别稳定**，这是 04 的责任。
- [ ] **`source` 是独立字段，不拼进 `note`**（依赖 06）：`source` 落库，标识这批数据来自哪个客户端（`iphone-health`、`agent-vision`）。**`note` 只归本人所有，服务端不写入**——Agent 要标注估算就在请求里显式给 `note` 值。
  - **不拼前缀的两个理由**：一是前缀会**逐次累积**（“覆盖时保留原 note”与“每次拼前缀”组合出“iPhone 健康 iPhone 健康”），导致 **no-op 短路永不成立、每次推送都推进版本**；二是既有导入去重（`src/data-transfer.ts:105`）比较 `note` 是否相等，混入来源标记就把来源算进了“同一条记录”的判定。
- [ ] 合并后的载荷经既有 `normalizeSnapshot` 校验，非法记录整批拒绝且不落半条；空库返回"尚未导入"而非静默创建事实来源。
- [ ] ingest 写入记入既有审计表，`operation` 取 `ingest`；新增迁移 `functions/migrations/0003_ingest_operation.sql` 重建表以容纳新操作类型，**保留既有行与 ID**。
- [ ] **`0003` 的 DDL 必须逐字复制 `0002` 的 `result` 取值集合**（`success` / `version-conflict` / `database-unavailable` / `not-initialized` / `unknown`），只给 `operation` 加 `ingest`。**照抄 `0001` 会把 `result` 退回三值**：而 `AUDIT_WRITE` 与状态写入在**同一个 D1 batch** 里，任何一次走“未初始化/未知”分支的保存都会因约束失败而整批回滚，并被包装成 `D1UnavailableError`——表现是“保存失败”，真因却是审计表定义退化。
- [ ] **`AuditOperation` 联合类型**（`functions/_lib/audit.ts:4`）新增 `'ingest'`；并核对 `functions/api/snapshot.ts:46` 的 `Extract<AuditOperation, 'save' | 'restore'>` 不受影响。
- [ ] ingest 权限范围仅限增改记录：不能改 settings、不能清空、不能迁移、不能备份、不能恢复。
- [ ] 新路由加入**三处**路由注册：`tests/deployment-routes.test.ts:49` 与 `tests/bootstrap-closure.test.ts:128` 的精确路由清单断言（后者同时断言新路由不含 setup/注册/找回字样），以及 `tests/support/cloudflare-runtime.ts` 的 `routes` map——后者有独立的文件到路由映射，漏加会抛 “no Pages Function is deployed”。三处都要显式包含 `ingest`。
- [ ] **测试运行时的 env 也要加 `VITA_LOG_INGEST_TOKEN`**（`tests/support/cloudflare-runtime.ts` 的 env 构造），否则路由拿不到令牌来源。
- [ ] 测试覆盖：认证失败被拒、跨站请求不被 CORS 策略放过、各类型自然键正确、同键覆盖不产生重复、重推幂等、保留 id 与 createdAt、批量只推进一次版本、非法记录整批拒绝不落半条、空库与 D1 故障 fail-closed、冲突重试后结果正确、审计写入正确、越权操作被拒。

## Comments

### 边界

- 本票只交付服务端路由与合并逻辑。iPhone 采集端归 03，Agent 识别与投递归 04。
- 合并逻辑必须是**唯一**的自然键与覆盖实现，不得另写一份与网页编辑器不一致的规则；与 `src/record-editor.ts`、`src/activity-editor.ts`、`src/data-transfer.ts` 的既有约束保持一致。
- 本路由不经由 `src/d1-storage.ts` 等浏览器适配器，因此不改动前端任何代码；前端是否需要显示来源标注另行评估。
