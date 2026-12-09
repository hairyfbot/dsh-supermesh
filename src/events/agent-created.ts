import type { Context } from '@deepseek-ai/cordis'
import type { Agent } from '@deepseek-ai/dsh-agent'
import type { AgentPreset } from '@/ai/preset'
import { agents } from '@/ai'
import { worker } from '@/ai/worker'
import { inbox } from '@/service/inbox'
import { roleModel } from '@/service/role-model'
import { session } from '@/service/session'
import { setting } from '@/service/setting'
import { skill } from '@/service/skill'

export async function handleAgentCreated(ctx: Context, agent: Agent): Promise<undefined> {
  const role = await session.attach(agent)
  if (role === 'worker') {
    ctx.effect(() => agent.ctx.effect(() => {
      const disposers = [
        ...worker.tools.map(tool => agent.ctx.tools.register(tool)),
        agent.ctx.systemPrompt.section({
          name: 'supermesh:worker',
          order: agent.ctx.systemPrompt.getSectionOrder('DEPLOYMENT_PERSONA_PREFIX') + 10,
          text: worker.instruction,
          interpolate: false,
        }),
      ]
      return () => disposers.forEach(dispose => dispose())
    }, 'supermesh:worker-runtime'), 'supermesh:agent-worker')
    await ctx.effect(async function* () {
      yield await agent.ctx.effect(() => skill.installRole(agent.ctx, 'worker'), 'supermesh:worker-skills')
    }, 'supermesh:agent-worker-skills')
  }
  else {
    const id = ctx.agentPresets.composedPreset(agent.ctx)
    const definition = agents[id as keyof typeof agents] as AgentPreset | undefined
    if (definition?.tools.length) {
      ctx.effect(() => agent.ctx.effect(() => {
        const disposers = definition.tools.map(tool => agent.ctx.tools.register(tool))
        return () => disposers.forEach(dispose => dispose())
      }, 'supermesh:tools'), 'supermesh:agent-tools')
    }
  }
  if (!role)
    return
  const configured = (await setting.load()).models[role]
  if (configured) {
    await roleModel.initialize(agent, configured).catch((error: unknown) => {
      ctx.logger.warn('supermesh: role model init failed for %s: %s', role, error instanceof Error ? error.message : String(error))
    })
  }
  if (role === 'worker')
    return
  ctx.effect(() => agent.ctx.on('agent/status', ({ status }) => {
    if (status === 'idle')
      void inbox.notify(agent).catch(error => ctx.logger.error(error))
  }), 'supermesh:mailbox-notice')
  await inbox.notify(agent)
}
