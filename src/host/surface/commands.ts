/**
 * The `/iterate` slash command: open the console, read the metrics, propose,
 * roll back, or forget an experience. It never applies a change without the
 * user's explicit sub-command (architecture §3.4.9).
 *
 * @module dsh-evolve/host/surface/commands
 */

import type { CommandResult } from '@deepseek-ai/dsh-commands'
import type { Runtime } from '../runtime.ts'
import { confidenceMatrix, loopStatus, smartness } from '../insight/index.ts'
import { propose } from '../loop.ts'
import { rollbackJournal } from '../apply/rollback.ts'
import { forgetExperience } from '../memory/experiences.ts'

/** Register the command. */
export function registerCommands(runtime: Runtime): void {
  // `commands` is optional; join it through `ctx.inject`.
  runtime.ctx.effect(() => runtime.ctx.inject(['commands'], host => host.effect(() => host.commands.register({
    name: 'iterate',
    description: 'Open the Evolve console, read smartness, propose a change, roll one back, or forget an experience.',
    input: { hint: '[smartness|insights|propose|rollback <journalId>|forget <experienceId>]' },
    async handler({ agent, rawInput }): Promise<CommandResult> {
      const [command, argument] = rawInput.trim().split(/\s+/, 2)
      const sessionId = agent.session.id
      switch (command ?? 'smartness') {
        case 'smartness': {
          const view = smartness(runtime, sessionId)
          return { kind: 'success', text: `聪明度指数 SI = ${view.si.toFixed(3)}（${view.taskClass}，${view.windows} 个窗口）` }
        }
        case 'insights': {
          const view = smartness(runtime, sessionId)
          const loop = loopStatus(runtime)
          const cells = confidenceMatrix(runtime).slice(0, 5)
          return {
            kind: 'success',
            text: [
              `SI = ${view.si.toFixed(3)} · ${view.taskClass}`,
              `待审阅 ${loop.pendingReview} · 观测中 ${loop.observing} · 经验 ${loop.experiences}`,
              ...cells.map(cell => `${cell.key}: ${cell.mean.toFixed(2)} ${cell.autoEligible ? '✓auto' : '✗confirm'}`),
            ].join('\n'),
          }
        }
        case 'propose': {
          const created = await propose(runtime, sessionId)
          return { kind: 'success', text: created.length === 0 ? '没有新的可检验假设。' : `已生成 ${created.length} 个候选，等待审阅。` }
        }
        case 'rollback': {
          if (argument === undefined) return { kind: 'error', text: '用法：/iterate rollback <journalId>' }
          const result = await rollbackJournal({ ledger: runtime.ledger, targets: runtime.targets, config: runtime.config, host: runtime.ctx, now: runtime.now }, argument, 'user')
          return result.ok ? { kind: 'success', text: `已回滚 ${argument}。` } : { kind: 'error', text: result.error ?? '回滚失败' }
        }
        case 'forget': {
          if (argument === undefined) return { kind: 'error', text: '用法：/iterate forget <experienceId>' }
          const ok = await forgetExperience(runtime.ledger, argument)
          return ok ? { kind: 'success', text: `已忘记 ${argument}。` } : { kind: 'error', text: '经验条目不存在。' }
        }
        default:
          return { kind: 'error', text: `未知子命令：${command}。可用：smartness|insights|propose|rollback|forget` }
      }
    },
  }), 'Evolve: iterate command')), 'Evolve: commands')
}
