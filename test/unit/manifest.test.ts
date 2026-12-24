import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { satisfies } from 'semver';

/**
 * 装机契约（ADR-0024）：DSH 版本门禁与「零运行时依赖」的边界。
 *
 * 这些字段错了不会让任何行为测试变红：要么在别人的机器上装不上，要么让 npm 装进
 * 第二份宿主包（Symbol 查表失效，症状是插件加载不上），所以单独立一组断言。
 */
const manifest = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')) as {
  engines?: Record<string, string>;
  dependencies?: Record<string, string>;
  optionalDependencies?: Record<string, string>;
  peerDependencies?: Record<string, string>;
  peerDependenciesMeta?: Record<string, { optional?: boolean }>;
  devDependencies?: Record<string, string>;
};

const DSH_RANGE = '>=0.2.2-rc.1';

test('DSH 门禁看 engines.dsh：只设下界，不设上限', () => {
  const range = manifest.engines?.dsh ?? '';
  // 有 engines.dsh 时 DSH 只按它判兼容；缺了会退化成「按 DSH peer 反推」，
  // 那样多加一个 peer 就顺手改了装机门槛。
  assert.equal(range, DSH_RANGE, '只声明下界；上界由功能回退承担，不按版本拦未来宿主');
});

test('DSH 门禁按 includePrerelease 判定：下界之前不放行，之后（含未来版本与预发布）都放行', () => {
  const cases: [string, boolean][] = [
    ['0.2.1', false],
    ['0.2.2-rc.1', true],
    ['0.2.3', true],
    ['0.3.0-alpha.1', true],
    ['0.3.0', true],
    ['0.4.0-alpha.1', true],
    ['0.4.0', true],
    ['0.4.9', true],
    ['0.5.0-alpha.1', true],
    ['1.0.0', true],
  ];
  for (const [version, expected] of cases) {
    assert.equal(
      satisfies(version, DSH_RANGE, { includePrerelease: true }),
      expected,
      `${version} 在 ${DSH_RANGE} 下应为 ${expected}`,
    );
  }
});

test('node 门槛对齐 DSH 0.4：24.22.3 起与 26.13.1 起', () => {
  assert.equal(manifest.engines?.node, '^24.22.3 || >=26.13.1');
});

test('DSH 包只作可选 peer：npm 装机不去拉宿主包', () => {
  assert.deepEqual(Object.keys(manifest.dependencies ?? {}), [], '运行时依赖必须为空');
  assert.deepEqual(Object.keys(manifest.optionalDependencies ?? {}), [], '可选依赖也不能有');

  const peers = Object.keys(manifest.peerDependencies ?? {});
  assert.ok(peers.length > 0, '必须声明 peerDependencies');
  for (const name of peers) {
    assert.match(name, /^@deepseek-ai\//, `peer 只允许宿主平台包：${name}`);
    // 非可选 peer 会被 npm 自动装进项目：那是宿主包的第二个副本。
    assert.equal(manifest.peerDependenciesMeta?.[name]?.optional, true, `${name} 必须标 optional`);
  }
});

test('peer 的版本范围与 engines.dsh 保持一致', () => {
  // 两边各写各的，迟早会出现「门禁放行、peer 更严」的组合，装机时才炸。
  assert.equal(manifest.peerDependencies?.['@deepseek-ai/dsh'], DSH_RANGE);
});

test('客户端按 React 19 类型校验，但不引入运行时依赖或 peer', () => {
  assert.match(manifest.devDependencies?.['@types/react'] ?? '', /^19\./);
  assert.equal(manifest.devDependencies?.react, undefined);
  assert.equal(manifest.devDependencies?.['react-dom'], undefined);
  assert.equal(manifest.peerDependencies?.react, undefined);
  assert.equal(manifest.peerDependencies?.['react-dom'], undefined);
});
