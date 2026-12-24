import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';

import { REQUIRED_CONTRACT } from '../../src/client/constants.ts';
import { fallbackTranslate } from '../../src/client/locales.ts';
import { STYLE_ID } from '../../src/client/styles.ts';

type Cleanup = () => void;
type EffectSlot = { kind: 'effect'; deps?: readonly unknown[]; create: () => unknown; cleanup?: Cleanup; dirty: boolean };
type HookSlot =
  | { kind: 'state'; value: unknown }
  | { kind: 'ref'; value: { current: unknown } }
  | { kind: 'memo'; value: unknown; deps?: readonly unknown[] }
  | EffectSlot;

function depsChanged(previous: readonly unknown[] | undefined, next: readonly unknown[] | undefined): boolean {
  if (previous === undefined || next === undefined || previous.length !== next.length) return true;
  return previous.some((value, index) => !Object.is(value, next[index]));
}

/** 最小 hooks 运行器：只渲染一个函数组件，并能按依赖变化执行 effect/cleanup。 */
function createPanelHarness() {
  const nodes = new Map<string, { id: string; textContent: string; remove(): void }>();
  const doc = {
    getElementById: (id: string) => nodes.get(id) ?? null,
    createElement() {
      const node = { id: '', textContent: '', remove() { nodes.delete(node.id); } };
      return node;
    },
    head: {
      appendChild(node: { id: string }) {
        nodes.set(node.id, node as { id: string; textContent: string; remove(): void });
      },
    },
  } as unknown as Document;

  const slots: HookSlot[] = [];
  let cursor = 0;
  let component: ((props: any) => unknown) | null = null;
  let props: any = null;
  let tree: unknown = null;
  let mounted = false;
  let scheduled = false;

  function schedule(): void {
    if (!mounted || scheduled) return;
    scheduled = true;
    queueMicrotask(() => {
      scheduled = false;
      if (mounted) render();
    });
  }

  function slot<T extends HookSlot>(create: () => T): T {
    const index = cursor;
    cursor += 1;
    if (slots[index] === undefined) slots[index] = create();
    return slots[index] as T;
  }

  function render(): void {
    if (!mounted || component === null) return;
    cursor = 0;
    tree = component(props);
    for (const item of slots) {
      if (item.kind !== 'effect' || !item.dirty) continue;
      item.dirty = false;
      item.cleanup?.();
      const cleanup = item.create();
      item.cleanup = typeof cleanup === 'function' ? cleanup as Cleanup : undefined;
    }
  }

  const react = {
    createElement: (type: unknown, elementProps: unknown, ...children: unknown[]) =>
      ({ type, props: elementProps ?? {}, children }),
    useState(initial: unknown) {
      const state = slot(() => ({ kind: 'state' as const, value: typeof initial === 'function' ? initial() : initial }));
      const setState = (next: unknown) => {
        const value = typeof next === 'function' ? next(state.value) : next;
        if (Object.is(value, state.value)) return;
        state.value = value;
        schedule();
      };
      return [state.value, setState];
    },
    useRef(initial: unknown) {
      return slot(() => ({ kind: 'ref' as const, value: { current: initial } })).value;
    },
    useCallback(fn: unknown, deps?: readonly unknown[]) {
      const memo = slot(() => ({ kind: 'memo' as const, value: fn, ...(deps ? { deps } : {}) }));
      if (depsChanged(memo.deps, deps)) {
        memo.value = fn;
        memo.deps = deps;
      }
      return memo.value;
    },
    useMemo(factory: () => unknown, deps?: readonly unknown[]) {
      const memo = slot<{ kind: 'memo'; value: unknown; deps?: readonly unknown[] }>(
        () => ({ kind: 'memo', value: undefined, deps: ['__uncomputed__'] }),
      );
      if (depsChanged(memo.deps, deps)) {
        memo.value = factory();
        memo.deps = deps;
      }
      return memo.value;
    },
    useEffect(create: () => unknown, deps?: readonly unknown[]) {
      const index = cursor;
      cursor += 1;
      const existing = slots[index] as EffectSlot | undefined;
      if (existing === undefined) {
        slots[index] = { kind: 'effect', deps, create, dirty: true };
        return;
      }
      existing.create = create;
      if (depsChanged(existing.deps, deps)) {
        existing.deps = deps;
        existing.dirty = true;
      }
    },
  };

  const intervals = new Map<number, () => void>();
  let timerId = 0;
  const source = readFileSync(new URL('../../lib/client.js', import.meta.url), 'utf8');
  let definition: { id: string; factory: (require: (spec: string) => unknown) => any } | null = null;
  const sandbox = {
    window: { __ModuleLoader__: { load: (value: typeof definition) => { definition = value; } } },
    document: doc,
    console,
    setTimeout: () => ++timerId,
    clearTimeout: () => undefined,
    setInterval: (fn: () => void) => {
      const id = ++timerId;
      intervals.set(id, fn);
      return id;
    },
    clearInterval: (id: number) => { intervals.delete(id); },
    Request,
    Response,
    AbortSignal,
  };
  vm.runInNewContext(source, sandbox, { filename: 'lib/client.js' });
  const loaded = definition as { id: string; factory: (require: (spec: string) => unknown) => any } | null;
  assert.ok(loaded, 'client.js 没有注册模块加载器工厂');
  const exports = loaded.factory((spec: string) => {
    if (spec === 'react') return react;
    throw new Error(`未预期的平台模块：${spec}`);
  });

  const registrations: { name: string; component: (props: any) => unknown }[] = [];
  const cleanups: Cleanup[] = [];
  exports.apply({
    effect: (execute: () => unknown) => {
      const cleanup = execute();
      if (typeof cleanup === 'function') cleanups.push(cleanup as Cleanup);
      return undefined;
    },
    locale: { register: () => () => undefined, bind: () => (key: string) => key },
    connection: { rpc: { call: async () => ({ result: { ok: true, value: {} } }) } },
    slots: {
      inject: (_name: string, install: () => unknown) => install(),
      register: (spec: { name: string }, value: (props: any) => unknown) => {
        registrations.push({ name: spec.name, component: value });
        return () => undefined;
      },
    },
  });
  component = registrations[0]?.component ?? null;
  assert.ok(component, '设置页面板未注册');

  return {
    nodes,
    intervals,
    mount(nextProps: any) {
      props = nextProps;
      mounted = true;
      render();
    },
    currentTree: () => tree,
    unmount() {
      mounted = false;
      for (const item of slots) {
        if (item.kind === 'effect') {
          item.cleanup?.();
          item.cleanup = undefined;
        }
      }
      cleanups.splice(0).reverse().forEach((cleanup) => cleanup());
    },
  };
}

function findProps(tree: unknown, predicate: (props: any) => boolean): any {
  if (tree === null || typeof tree !== 'object') return null;
  if (Array.isArray(tree)) {
    for (const child of tree) {
      const found = findProps(child, predicate);
      if (found !== null) return found;
    }
    return null;
  }
  const node = tree as { props?: any; children?: unknown[] };
  if (node.props && predicate(node.props)) return node.props;
  for (const child of node.children ?? []) {
    const found = findProps(child, predicate);
    if (found !== null) return found;
  }
  return null;
}

function baseStatus(modelCatalogRevision: number) {
  return {
    contract: REQUIRED_CONTRACT,
    version: '0.4.3',
    modelCatalogRevision,
    enabled: true,
    superagent: false,
    superagentAvailable: true,
    ownFeatures: false,
    ownerKnown: false,
    pendingQuestions: 0,
    pendingApprovals: 0,
    questionReminders: true,
    questionDelayMinutes: 5,
    trackingTasks: 0,
    longTaskThresholdMinutes: 30,
    failureReminders: true,
    direct: { available: true, bound: false, workspaceId: '', busyMode: 'queue', running: false, model: null, replyStatus: false },
    loggedIn: false,
    login: { phase: 'idle', refreshed: 0 },
    health: { state: 'down' },
    bridge: { registered: false, features: [] },
  };
}

const settle = () => new Promise((resolve) => setImmediate(resolve));

test('客户端面板：模型目录随 host 接入、替换与撤销的代次刷新', async () => {
  const harness = createPanelHarness();
  let revision = 0;
  let available = false;
  const calls: string[] = [];
  const rpcCall = async (endpoint: string) => {
    calls.push(endpoint);
    if (endpoint === 'status') return baseStatus(revision);
    if (endpoint === 'workspaces.list') return { available: true, items: [] };
    if (endpoint === 'models.list') {
      if (!available) return { available: false, reason: '模型目录未就绪', default: null, items: [], unavailableProviders: [] };
      return {
        available: true,
        default: { provider: `p${revision}`, model: 'm1' },
        items: [{ provider: `p${revision}`, model: 'm1', label: 'M1', providerName: 'P', efforts: [] }],
        unavailableProviders: [],
      };
    }
    throw new Error(`未预期的端点：${endpoint}`);
  };
  const directProps = () => findProps(harness.currentTree(), (value) =>
    typeof value === 'object' && value !== null && 'models' in value && 'workspacesReady' in value);
  const modelCalls = () => calls.filter((endpoint) => endpoint === 'models.list').length;
  const poll = async () => {
    for (const tick of harness.intervals.values()) tick();
    await settle();
  };

  try {
    harness.mount({ t: fallbackTranslate, rpcCall });
    await settle();
    assert.equal(modelCalls(), 1, '首次状态到达后拉一次模型目录');
    assert.equal(directProps()?.models?.available, false);
    assert.ok(harness.nodes.has(STYLE_ID), '面板渲染后应注入内联样式');

    revision = 1;
    available = true;
    await poll();
    assert.equal(modelCalls(), 2, 'modelController 接入换代后应重拉目录');
    assert.equal(directProps()?.models?.available, true);
    assert.equal(directProps()?.models?.items?.[0]?.provider, 'p1');

    revision = 2;
    available = false;
    await poll();
    assert.equal(modelCalls(), 3, '目录源替换或撤销换代后应重拉目录');
    assert.equal(directProps()?.models?.available, false);
    assert.match(directProps()?.models?.reason ?? '', /未就绪/);
  } finally {
    harness.unmount();
    await settle();
  }
  assert.equal(harness.nodes.has(STYLE_ID), false, '插件卸载清理 effect 应移除面板样式');
});
