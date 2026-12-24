/**
 * 运行期的装配工厂：默认 iLink 客户端与独立模式栈的构造细节。
 *
 * 从 `runtime.ts` 拆出（AGENTS.md 文件规模规则）：运行期只传配置、当前依赖与读状态的
 * 闭包；这里不保存状态，也不承担生命周期。
 */

import { createApi } from './ilink/api.ts';
import type { ILinkApi } from './ilink/api.ts';
import { DEFAULT_DIRECT_BUSY_MODE } from './config.ts';
import type { PluginConfig } from './config.ts';
import type { AgentModelLookup } from './direct-model.ts';
import type { DirectController } from './direct.ts';
import type { RuntimeLogger, RuntimeStatus } from './runtime-status.ts';
import { DirectStack } from './standalone/stack.ts';
import { CHANNEL_VERSION } from '../shared/version.ts';

/** 没有测试注入时创建宿主协议的 iLink 客户端。 */
export function createRuntimeApiFactory(
  fetch?: typeof globalThis.fetch,
): (options: { baseUrl: string; token?: string; botAgent: string }) => ILinkApi {
  return (options) => createApi({
    baseUrl: options.baseUrl,
    ...(options.token !== undefined ? { token: options.token } : {}),
    channelVersion: CHANNEL_VERSION,
    botAgent: options.botAgent,
    ...(fetch ? { fetch } : {}),
  });
}

export interface DirectStackAssembly {
  config: PluginConfig;
  dir: string;
  logger: RuntimeLogger;
  now: () => number;
  owner: { reply(text: string): Promise<boolean>; isOwner(sender: string): boolean };
  controller: () => DirectController | null;
  agents: () => AgentModelLookup | null;
  ownerLabel: () => string;
  defaultWorkspaceId: () => string;
  status: () => RuntimeStatus;
}

/** 把运行期的配置与实时读口装配成独立模式栈。 */
export function createDirectStack(wiring: DirectStackAssembly): DirectStack {
  return new DirectStack({
    dir: wiring.dir,
    controller: wiring.controller,
    agents: wiring.agents,
    send: (text) => wiring.owner.reply(text),
    isOwner: (sender) => wiring.owner.isOwner(sender),
    ownerLabel: wiring.ownerLabel,
    defaultWorkspaceId: wiring.defaultWorkspaceId,
    hostStatus: () => {
      const { loggedIn, accountTail, health, pendingQuestions, pendingApprovals, direct } = wiring.status();
      return { loggedIn, ...(accountTail === undefined ? {} : { accountTail }), health, pendingQuestions, pendingApprovals, direct };
    },
    model: wiring.config.directModel ?? null,
    workspaceId: wiring.config.directWorkspaceId ?? '',
    busyMode: wiring.config.directBusyMode ?? DEFAULT_DIRECT_BUSY_MODE,
    replyStatus: wiring.config.replyStatus ?? false,
    logger: wiring.logger,
    now: wiring.now,
    ...(wiring.config.maxText !== undefined ? { maxText: wiring.config.maxText } : {}),
  });
}
