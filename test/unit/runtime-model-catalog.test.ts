import assert from 'node:assert/strict';
import { test } from 'node:test';

import { WeixinRuntime } from '../../src/host/runtime.ts';
import { saveDirect } from '../../src/host/panel-actions.ts';
import { fakeApi, withDir } from './helpers/runtime-harness.ts';

/** DSH 0.4 的 sessionController：只有会话操作，没有 modelCatalog。 */
function sessionWithoutCatalog() {
  return {
    async create() {
      return { sessionId: 'sess-1' };
    },
    async prompt() {
      return { accepted: true };
    },
  };
}

test('模型目录：DSH 0.4 走 modelController.catalog()，会话服务不再提供模型目录', async () => {
  await withDir(async (dir) => {
    const runtime = new WeixinRuntime({ config: { dataDir: dir, superagent: false }, createApi: fakeApi().createApi });
    runtime.attachSessionController(sessionWithoutCatalog());
    runtime.attachModelController({
      async catalog() {
        return {
          default: { provider: 'p1', model: 'm1' },
          groups: [{
            id: 'p1',
            name: 'P1',
            models: [{
              id: 'm1',
              name: 'M1',
              reasoning: { efforts: [{ id: 'high', name: '高' }], defaultEffort: 'high' },
            }],
          }],
          failures: [{ id: 'p2', name: 'P2', message: 'no key' }],
        };
      },
    });
    await runtime.start();
    assert.equal(runtime.status().modelCatalogRevision, 1);

    const view = await runtime.panelActions().models();
    assert.equal(view.available, true);
    assert.deepEqual(view.default, { provider: 'p1', model: 'm1' });
    assert.deepEqual(view.items.map((item) => `${item.provider}/${item.model}`), ['p1/m1']);
    assert.deepEqual(view.unavailableProviders, ['p2']);
    assert.deepEqual(view.items[0]?.efforts, [{ id: 'high', label: '高' }]);

    await saveDirect(runtime.panelActions(), { model: { provider: 'p1', model: 'm1', reasoningEffort: 'high' } });
    assert.deepEqual(runtime.status().direct.model, { provider: 'p1', model: 'm1', reasoningEffort: 'high' });
    await runtime.stop();
  });
});

test('模型目录：modelController 晚到、替换与撤销都会切换来源并递增代次', async () => {
  await withDir(async (dir) => {
    const runtime = new WeixinRuntime({ config: { dataDir: dir }, createApi: fakeApi().createApi });
    const controller = {
      async catalog() {
        return { groups: [{ id: 'p1', name: 'P1', models: [{ id: 'm1', name: 'M1' }] }] };
      },
    };
    assert.equal(runtime.status().modelCatalogRevision, 0);
    runtime.attachModelController(controller);
    assert.equal(runtime.status().modelCatalogRevision, 1);
    assert.equal((await runtime.panelActions().models()).available, true);

    runtime.attachModelController(controller);
    assert.equal(runtime.status().modelCatalogRevision, 1, '同一服务重复接入不换代次');

    runtime.attachModelController({
      async catalog() {
        return { groups: [{ id: 'p2', name: 'P2', models: [{ id: 'm2', name: 'M2' }] }] };
      },
    });
    assert.equal(runtime.status().modelCatalogRevision, 2);
    assert.deepEqual((await runtime.panelActions().models()).items.map((item) => item.provider), ['p2']);

    runtime.attachModelController(null);
    assert.equal(runtime.status().modelCatalogRevision, 3);
    assert.equal((await runtime.panelActions().models()).available, false);
    runtime.attachModelController(null);
    assert.equal(runtime.status().modelCatalogRevision, 3, '原本没有服务时撤销不换代次');
    await runtime.stop();
  });
});

test('模型目录：新入口优先于旧 sessionController.modelCatalog，且失败不静默回退', async () => {
  await withDir(async (dir) => {
    let oldCalls = 0;
    const legacy = {
      ...sessionWithoutCatalog(),
      async modelCatalog() {
        oldCalls += 1;
        return { groups: [{ id: 'old', name: 'Old', models: [{ id: 'm-old', name: 'Old' }] }] };
      },
    };
    const runtime = new WeixinRuntime({ config: { dataDir: dir }, createApi: fakeApi().createApi });
    runtime.attachSessionController(legacy);
    runtime.attachModelController({
      async catalog() {
        return { groups: [{ id: 'new', name: 'New', models: [{ id: 'm-new', name: 'New' }] }] };
      },
    });
    assert.deepEqual((await runtime.panelActions().models()).items.map((item) => item.provider), ['new']);
    assert.equal(oldCalls, 0);

    runtime.attachModelController({
      async catalog() {
        throw new Error('models offline');
      },
    });
    const failed = await runtime.panelActions().models();
    assert.equal(failed.available, false);
    assert.match(failed.reason ?? '', /models offline/);
    assert.equal(oldCalls, 0, '新入口失败不能悄悄换旧入口的结果');
    await runtime.stop();
  });
});

test('模型目录：0.4 没有 modelController 时明确不可用，旧会话回退仍可用', async () => {
  await withDir(async (dir) => {
    const runtime = new WeixinRuntime({ config: { dataDir: dir }, createApi: fakeApi().createApi });
    runtime.attachSessionController(sessionWithoutCatalog());
    assert.equal((await runtime.panelActions().models()).available, false);

    // 旧宿主：只有 sessionController.modelCatalog，也继续能读。
    runtime.attachSessionController({
      ...sessionWithoutCatalog(),
      async modelCatalog() {
        return { groups: [{ id: 'old', name: 'Old', models: [{ id: 'm-old', name: 'Old' }] }] };
      },
    });
    assert.deepEqual((await runtime.panelActions().models()).items.map((item) => item.provider), ['old']);
    await runtime.stop();
  });
});
