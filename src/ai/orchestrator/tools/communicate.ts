import { defineTool } from '@deepseek-ai/dsh-tools'
import { isChatChannelId, normalizeAndValidateTicketApproval, registerTicketApproval } from '@/channel/chat'
import { db } from '@/database'
import { resolveChatTriggerAuthority } from '@/service/admission'
import { chat } from '@/service/chat'
import { session } from '@/service/session'

export const ask_user = defineTool({
  name: 'ask_user',
  description: '问人。只有主编排能问 —— 它是唯一能触达人类的一层。',
  parameters: {
    question: {
      type: 'string',
      required: true,
      description: '要人回答的问题。涉及范围、验收或取舍时，按提问协议整理成「2-4 个选项 + (Recommended) 推荐项」一次问完，写成人类听得懂的话，不要带技术黑话。',
    },
    triggerId: {
      type: 'string',
      description: '问题发到哪个渠道；给了就锚在这条触发上，省略则只留在面板里。',
    },
    approval: {
      type: 'object',
      additionalProperties: false,
      description: '群聊被动触发需要人工确认建单时附带的结构化审批信息；提供后必须同时传聊天触发的 triggerId 与非空 title，将在聊天渠道发送确认卡片/按钮并在面板待办提供一键允许/忽略。',
      properties: {
        title: {
          type: 'string',
          required: true,
          description: '拟创建的工单标题（非空）。',
        },
        projectId: {
          type: 'string',
          description: '拟归属的项目 ID（可选，若提供必须为可用项目 ID）。',
        },
        summary: {
          type: 'string',
          description: '简短背景摘要。',
        },
      },
    },
  },
  output: {
    schema: { type: 'string', description: 'ask 的 id 与投递去向。' },
    render: (_args, value) => [{ type: 'text', text: value }],
  },
  execute: async (args, exec) => {
    const identity = await session.resolve(exec.agent?.session.id ?? '')
    if (!identity)
      throw new Error('当前会话没有 Supermesh 身份')
    if (identity.role !== 'main')
      throw new Error('仅主编排可调用')
    const trigger = args.triggerId ? await db.trigger.findById(args.triggerId) : null
    if (args.triggerId && !trigger)
      throw new Error('触发不存在')
    const thread = trigger ? await db.thread.findById(trigger.threadId) : null
    if (trigger && (!thread || thread.kind === 'ci' || (thread.kind !== 'chat' && !thread.url)))
      throw new Error('该触发没有可回复地址')

    if (args.approval && trigger && thread?.kind === 'chat' && isChatChannelId(thread.channelId) && Boolean(trigger.mentioned)) {
      const authority = await resolveChatTriggerAuthority(trigger, thread)
      if (authority && !authority.canDispatch) {
        throw new Error(`触发 ${trigger.id} 的发送者不是管理员，不得发起建单审批卡片：请直接用 reply_channel 自然婉拒，提示由管理员亲自 @ 发起任务。`)
      }
    }

    const approval = args.approval
      ? await normalizeAndValidateTicketApproval({ approval: args.approval, trigger, thread })
      : undefined

    const existing = (await db.inbox.listPendingAsk()).find(row => row.origin === 'main' && row.message === args.question && row.triggerId === (args.triggerId ?? null))
    const row = existing ?? await db.inbox.enqueueAsk({
      type: 'user',
      origin: 'main',
      kind: 'ask',
      triggerId: trigger?.id ?? null,
      threadId: thread?.id ?? null,
      projectId: approval?.projectId ?? thread?.projectId ?? null,
      message: args.question,
    })

    if (approval && trigger && thread?.kind === 'chat' && isChatChannelId(thread.channelId)) {
      await registerTicketApproval({
        askId: row.id,
        channelId: thread.channelId,
        threadId: thread.id,
        triggerId: trigger.id,
        question: args.question,
        payload: approval,
      })
      void chat.getChannel(thread.channelId)?.publish(row.id).catch(() => undefined)
    }

    return JSON.stringify({ id: row.id, status: 'pending', delivery: row.triggerId ? 'queued' : 'panel' })
  },
})
