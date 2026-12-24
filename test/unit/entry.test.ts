import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { apply, inject, name } from '../../index.ts';
import type { ModelCatalogSource } from '../../src/host/direct-model.ts';
import type { PanelRoute, PluginContext } from '../../src/host/host-context.ts';
import { WeixinRuntime } from '../../src/host/runtime.ts';

test('插件名与 cordis.patch.yml 的 id 一致', () => {
  assert.equal(name, 'dsh-im-wechat');
});

test('顶层没有硬依赖：核心与面板服务都按需接入', () => {
  assert.deepEqual(inject, []);
});

test('apply 返回 void —— 返回值会被 Cordis 当成 effect，返回对象会让插件 failed', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'dsh-im-wechat-entry-'));
  try {
    const result = await apply({}, { dataDir: dir });
    assert.equal(result, undefined);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('装配时挂上面板 RPC 路由', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'dsh-im-wechat-entry-'));
  const routes: PanelRoute[] = [];
  const cleanups: (() => void)[] = [];
  const ctx: PluginContext = {
    effect: (execute: () => unknown) => {
      const dispose = execute();
      if (typeof dispose === 'function') cleanups.push(dispose as () => void);
      return undefined;
    },
    connection: {
      fetch: {
        register: (route: PanelRoute) => {
          routes.push(route);
          return () => undefined;
        },
      },
    },
  };
  try {
    await apply(ctx, { dataDir: dir });
    assert.equal(routes.length, 1);
    assert.equal(routes[0].path, '/api/dsh-im-wechat');
    assert.deepEqual(routes[0].methods, ['POST']);
    for (const cleanup of cleanups) cleanup();
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('缺 connection 服务时只记一条告警，不抛', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'dsh-im-wechat-entry-'));
  const warnings: unknown[] = [];
  try {
    await apply({ logger: { warn: (...args: unknown[]) => warnings.push(args) } }, { dataDir: dir });
    assert.equal(warnings.length > 0, true);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('装配时按需接入 DSH 0.4 的 modelController，清理后解挂并回退', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'dsh-im-wechat-entry-'));
  const injected: string[] = [];
  const cleanups: (() => void)[] = [];
  const modelCleanups: (() => void)[] = [];
  const received: (ModelCatalogSource | null)[] = [];
  const captured: { runtime: WeixinRuntime | null } = { runtime: null };
  const modelController: ModelCatalogSource = {
    async catalog() {
      return { groups: [{ id: 'marker-provider', name: 'Marker', models: [{ id: 'm1', name: 'M1' }] }] };
    },
  };
  const original = WeixinRuntime.prototype.attachModelController;
  WeixinRuntime.prototype.attachModelController = function (source) {
    received.push(source);
    captured.runtime = this;
    return original.call(this, source);
  };
  const ctx: PluginContext = {
    effect: (execute) => {
      const dispose = execute();
      if (typeof dispose === 'function') cleanups.push(dispose as () => void);
      return undefined;
    },
    inject: (services, install) => {
      injected.push(...services);
      if (services.includes('modelController')) {
        const scope: PluginContext = {
          effect: (execute) => {
            const dispose = execute();
            if (typeof dispose === 'function') modelCleanups.push(dispose as () => void);
            return undefined;
          },
        };
        (scope as PluginContext & { modelController?: unknown }).modelController = modelController;
        install(scope);
      }
      return undefined;
    },
  };
  try {
    await apply(ctx, { dataDir: dir });
    assert.ok(injected.includes('modelController'), 'apply 必须按需接入 modelController');
    assert.deepEqual(received, [modelController], '接入时必须把宿主服务交给运行期');
    assert.ok(captured.runtime, '应拿到装配出的运行期');
    const runtime = captured.runtime as WeixinRuntime;
    const live = await runtime.panelActions().models();
    assert.deepEqual(live.items.map((item) => item.provider), ['marker-provider']);
    assert.equal(modelCleanups.length, 1, '必须注册唯一的 modelController 解挂 effect');
    for (const cleanup of modelCleanups) cleanup();
    assert.deepEqual(received, [modelController, null], '清理时解挂 modelController');
    const after = await runtime.panelActions().models();
    assert.equal(after.available, false, '解挂后目录回退到不可用');
  } finally {
    WeixinRuntime.prototype.attachModelController = original;
    for (const cleanup of cleanups.reverse()) cleanup();
    await new Promise((resolve) => setImmediate(resolve));
    await rm(dir, { recursive: true, force: true });
  }
});
