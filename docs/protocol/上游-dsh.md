# 上游：DSH 0.4

记录 DSH 0.4 与插件相关的外部事实。正文核对的是 `deepseek-ai/deepseek-harness` 的 tag `dsh-v0.4.0-alpha.1`（`e018ed8b99eca2bef24dcd5299146e4e9ab002c4`，2026-12-23）；插件侧的适配实现见 `src/host/` 与对应测试。

## 版本基线

- 根 `package.json` 的 `engines.node` 从 `>=24.0.0` 一类基线收紧为 `^24.22.3 || >=26.13.1`；升级指南 `docs/upgrade-guide/v0.2.3-alpha.1/node-24-22-3/guide.md` 也把 Node 24.22.3 列为新基线。
- DSH 0.4.0-alpha.1 是预发布版本；门禁按 `includePrerelease` 匹配，`^0.4.0-alpha.1` 能放行它，`^0.4.0` 不能。

## 工作区：`Workspace.path` 改为 environment

- 升级指南：`docs/upgrade-guide/v0.4.0-alpha.1/workspace-environment/guide.md`。
- `packages/workspace/workspace/src/entity.ts` 的 `WorkspaceEntity` 不再有 `path`；工作区记录带 `defaultEnvironmentId`、`title`、`sessionIds`，目录移到 `environments` 表。
- `packages/workspace/workspace/src/index.ts` 的 `WorkspaceRegistry`：
  - `list()` 仍同步返回工作区实体；
  - `create(path, title?)` 仍存在，按主目录幂等；
  - `readonly environments: EnvironmentStore` 是公开属性，`mainDirectory(id)` 返回该 environment 的主目录（`packages/workspace/workspace/src/environments.ts`）；未知 id 会抛 `EnvironmentUnknownError`。

## 模型目录：`sessionController.modelCatalog()` → `modelController.catalog()`

- 升级指南：`docs/upgrade-guide/v0.2.3-alpha.3/models-remote/guide.md`。
- `packages/api/session-controller/src/index.ts` 不再有 `modelCatalog`；`SessionController` 保留 `create`、`prompt`、`list`、`rename`、`cancel` 等会话方法。
- `packages/api/settings-controller/src/index.ts` 的子插件注册 `ModelController`（服务名 `modelController`，`packages/api/settings-controller/src/models.ts`）；`catalog()` 返回 `default`、`routableProviders`、`groups`、`failures`，另带可选的辅助模型字段 `auxiliarySlots`、`auxiliaryAutomatic`。
- `groups[].id/name/models[].id/name/reasoning.efforts[]/reasoning.defaultEffort` 与 `failures[].id` 的字段形状和 0.2 的目录一致，现有解析可以直接消费。

## 客户端

- Web/Desktop 自 `v0.2.3-alpha.2` 起运行 React 19；升级指南 `docs/upgrade-guide/v0.2.3-alpha.2/react-19-client-runtime/guide.md` 要求客户端插件从模块表取 React。用 `@types/react@19.3.4` 对插件做 `tsc --noEmit` 实测零改动通过。
- 自 `v0.2.2-rc.2` 起模块注册支持 `meta.stylesheets`（`docs/upgrade-guide/v0.2.2-rc.2/client-module-metadata/guide.md`）；旧格式 bundle 仍能加载，但禁用/热替换后不再自动清理 bundle 自己注入的 `<style>`。
- Cordis 事件选项 `v0.4.0-alpha.1/cordis-event-options` 只接受对象（`{ prepend: true }`）；关联服务键的点号改冒号（`v0.4.0-alpha.1/cordis-associate-colon`）只影响带点的服务键。插件已用对象写法且只用简单服务名，不受影响。

## 未变化的宿主面

- `sessionController` 的会话方法、`PromptContentPart`（text/image/file）、`agents.get(id)` 与 `Agent.model.select()`、`session/event` 事件名与主要载荷、`approval/request`、`user-questions/request` 的 waterfall 形状与失败关闭语义都保留；`TurnEndReason` 的 `aborted.reason.kind === 'user'` 仍成立。
- `commands.register`、`attachments.readImage()`、`fileUploads.uploadStream()`、`present` 的 `deliverables/presented`（`PresentedFile.path`）仍在。
- 面板侧 `connection.fetch.register` / `connection.rpc.call`、`settings.section` 与 `plugins.bundle.config` 槽位、`ctx.locale.register/bind`、`ui-primitives` 的组件与图标导出仍在。

## 出处

- 官方 release：`gh release view dsh-v0.4.0-alpha.1 -R deepseek-ai/deepseek-harness`（2026-12-23）。
- 本机运行版本：`@deepseek-ai/dsh@0.4.0-alpha.1`；`dsh plugin --profile web list` 实测 0.4.3 的旧 `engines.dsh` 被门禁拦下。
- 上述源码路径均相对 `deepseek-harness` 仓库的 `dsh-v0.4.0-alpha.1` tag。
