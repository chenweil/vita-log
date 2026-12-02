# 06：记录身份与来源标记字段，以及 v1→v2 快照迁移

**What to build:** 给五类记录各增加两个可选字段（`clientRef`、`source`），并把 `SNAPSHOT_SCHEMA_VERSION` 升到 2，同时提供存量 v1 快照的前向迁移。这是 02 与 04 的前置：没有落库的 `clientRef`，饮食去重就是空话。

**Blocked by:** None (can start immediately)

**Status:** ready-for-agent

- [ ] **领域模型扩展**：`WeightRecord`、`MeasurementRecord`、`StepRecord`、`CheckinRecord`、`DietRecord` 各增加 `clientRef?: string` 与 `source?: string`。两者都可选——存量数据与网页手填记录没有它们。
- [ ] **归一化保留字段**：`normalizeWeights` / `normalizeMeasurements` / `normalizeSteps` / `normalizeCheckins` / `normalizeDiets`（`src/domain.ts`）逐字段重建记录，**未列入字段表的键会被静默丢弃**——新字段必须显式纳入，否则落库即丢，去重失效。
- [ ] **`SNAPSHOT_SCHEMA_VERSION` 升到 2**：该常量的校验是**严格相等**（`src/domain.ts:156`），升版后存量 v1 快照**无法直接读取**，`normalizeSnapshot` 会抛“不支持的健康数据快照版本”。
- [ ] **存量 v1 快照前向迁移**：提供把 v1 快照升到 v2 的迁移（五个记录数组的每条记录补上缺省的 `clientRef`/`source`），迁移后逐字节校验并核对记录数与日期范围。**迁移必须在改动生效前可执行**，否则已迁移到 D1 的数据无法读取。
- [ ] **迁移失败的处置**：迁移失败时**停止写入并如实报错**，不得回退成把 v1 当 v2 读（那会静默丢字段）或把数据当空快照处理（那会静默丢数据）。
- [ ] **公开投影**：`createPublicSnapshot` 逐字段复制五类记录（`src/public-snapshot.ts:62`），因此新字段**默认会被投影出去**。按 ADR-0003 的决策：`source` **保留**（对访客有意义——区分估算与实测），`clientRef` **剔除**（客户端内部标识，公开无意义且泄露内部结构）。
- [ ] **CSV 导出不带新字段**：CSV 是面向人工检查的交换格式，列头固定（`src/data-transfer.ts:15`）。JSON 完整备份**保留**新字段——它服务于恢复而非交换。
- [ ] **CSV 导入的去重语义不受影响**：`findDuplicate`（`src/data-transfer.ts:105`）比较的是日期、数值与 `note`，**不比较 `note` 之外的新字段**，因此新增 `clientRef`/`source` 不改变既有导入判定。
- [ ] **网页编辑器写回时不丢新字段**：`upsertWeight` / `upsertMeasurement`（`src/record-editor.ts`）、`saveDiet`（`src/diet-editor.ts`）、`saveStep`（`src/activity-editor.ts`）都**重建整条记录**。它们必须把既有记录的 `clientRef`/`source` 一并带入，否则本人在网页里改一条机器写的记录，会把来源标记抹掉——该记录随后会被当成“本人手写”而受手改保护，机器再也覆盖不了它。
- [ ] 测试覆盖：新字段在五类记录上均被归一化保留；v1 快照被拒绝并触发迁移而非被静默当空数据；迁移后记录数与日期范围不变；`source` 在公开投影中可见而 `clientRef` 不可见；CSV 导出不含新字段而 JSON 备份含；网页编辑器保存后 `clientRef`/`source` 不丢。

## Comments

### 为什么必须先做这一票

02 的"按 clientRef 去重`与 04 的"重推命中同一条`**都依赖 clientRef 落库**。字段只在请求里路过时，合并当次有效、落库即被归一化器丢弃（`src/domain.ts:264` 的字段表没有它），下次推送服务端认不出旧记录，去重失效。因此本票是 02 与 04 的前置，不是并行项。

### 迁移的强制性

- `SNAPSHOT_SCHEMA_VERSION` 是**快照内容**的版本，与 SQLite 的 `PRAGMA user_version`（数据库结构版本，`server/store.ts:34`）是两套东西，后者不受本次影响。
- ADR-0001 的"数据版本只支持前向迁移，启动时执行`讲的是 SQLite 结构层；**快照内容版本没有自动迁移机制**，必须专门实现。
- 因此顺序是硬约束：**先交付能迁移 v1 的代码，再让任何读取路径面对存量数据**。若先改常量再补迁移，存量 D1 数据会在一次代码升级后全部读不出来。

### 边界

- 本票不改 ingest 路由本身（归 02），不改前端界面（来源标记的展示另行评估）。
- 本票不引入新依赖。
