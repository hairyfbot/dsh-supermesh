import type { ChatInteractionAction } from '@/channel/chat/types'
import type { ChatApprovalSummary } from '@/types/chat'

export interface FeishuCardActionValue {
  action: 'approve' | 'reject'
  askId: string
  channelId: 'feishu'
}

export interface FeishuCardButton {
  tag: 'button'
  text: {
    tag: 'plain_text'
    content: string
  }
  type: 'primary' | 'danger' | 'default'
  value: FeishuCardActionValue
}

export interface FeishuInteractiveCard {
  config: {
    wide_screen_mode: boolean
    update_multi: boolean
  }
  header: {
    title: {
      tag: 'plain_text'
      content: string
    }
    template: 'blue' | 'green' | 'grey' | 'orange' | 'red'
  }
  elements: Record<string, unknown>[]
}

export interface FeishuCardCallbackResponse {
  toast?: {
    type: 'success' | 'info' | 'warning' | 'error'
    content: string
  }
  card?: {
    type: 'raw'
    data: FeishuInteractiveCard
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function parseValueRecord(raw: unknown): Record<string, unknown> | null {
  if (isRecord(raw))
    return raw
  if (typeof raw !== 'string' || !raw.trim())
    return null
  try {
    const parsed: unknown = JSON.parse(raw)
    return isRecord(parsed) ? parsed : null
  }
  catch {
    return null
  }
}

function buildApprovalBodyMarkdown(approval: ChatApprovalSummary, question?: string): string {
  const lines: string[] = []
  if (approval.title?.trim())
    lines.push(`**拟建工单：** ${approval.title.trim()}`)
  if (approval.projectId?.trim())
    lines.push(`**所属项目：** \`${approval.projectId.trim()}\``)

  const detail = approval.summary?.trim() || question?.trim() || approval.question.trim()
  if (detail) {
    if (lines.length > 0)
      lines.push('')
    lines.push(detail)
  }

  return lines.join('\n') || '检测到可跟进事项，请确认是否创建工单。'
}

export function buildFeishuApprovalCard(
  approval: ChatApprovalSummary,
  question?: string,
): FeishuInteractiveCard {
  const headerTitle = approval.title?.trim()
    ? `建单确认 · ${approval.title.trim()}`
    : '建单确认'
  const markdown = buildApprovalBodyMarkdown(approval, question)

  const actions: FeishuCardButton[] = [
    {
      tag: 'button',
      text: { tag: 'plain_text', content: '允许建单' },
      type: 'primary',
      value: {
        action: 'approve',
        askId: approval.askId,
        channelId: 'feishu',
      },
    },
    {
      tag: 'button',
      text: { tag: 'plain_text', content: '忽略' },
      type: 'danger',
      value: {
        action: 'reject',
        askId: approval.askId,
        channelId: 'feishu',
      },
    },
  ]

  return {
    config: {
      wide_screen_mode: true,
      update_multi: true,
    },
    header: {
      title: {
        tag: 'plain_text',
        content: headerTitle,
      },
      template: 'blue',
    },
    elements: [
      {
        tag: 'markdown',
        content: markdown,
      },
      {
        tag: 'hr',
      },
      {
        tag: 'action',
        actions,
      },
      {
        tag: 'note',
        elements: [
          {
            tag: 'plain_text',
            content: `也可引用回复「同意」或「忽略」（ID: ${approval.askId}）`,
          },
        ],
      },
    ],
  }
}

export function buildFeishuApprovalDecisionCard(
  summary: ChatApprovalSummary,
  statusText: string,
): FeishuInteractiveCard {
  const isApproved = summary.status === 'approved'
  const isRejected = summary.status === 'rejected'
  const template = isApproved ? 'green' : (isRejected ? 'grey' : 'blue')
  const titlePrefix = isApproved ? '已允许建单' : (isRejected ? '已忽略建单' : '建单确认')
  const headerTitle = summary.title?.trim()
    ? `${titlePrefix} · ${summary.title.trim()}`
    : titlePrefix

  const markdown = buildApprovalBodyMarkdown(summary)
  const noteParts = [statusText.trim() || titlePrefix]
  if (summary.decidedBy?.trim() && !noteParts[0]!.includes(summary.decidedBy.trim()))
    noteParts.push(`操作人：${summary.decidedBy.trim()}`)

  return {
    config: {
      wide_screen_mode: true,
      update_multi: true,
    },
    header: {
      title: {
        tag: 'plain_text',
        content: headerTitle,
      },
      template,
    },
    elements: [
      {
        tag: 'markdown',
        content: markdown,
      },
      {
        tag: 'hr',
      },
      {
        tag: 'note',
        elements: [
          {
            tag: 'plain_text',
            content: noteParts.join(' · '),
          },
        ],
      },
    ],
  }
}

export function parseFeishuCardAction(event: unknown): ChatInteractionAction | null {
  if (!isRecord(event))
    return null

  const header = isRecord(event.header) ? event.header : undefined
  const body = isRecord(event.event) ? event.event : event
  const actionObj = isRecord(body.action)
    ? body.action
    : (isRecord(event.action) ? event.action : null)
  if (!actionObj)
    return null

  const value = parseValueRecord(actionObj.value)
  if (!value)
    return null

  if (typeof value.channelId === 'string' && value.channelId !== 'feishu')
    return null

  const rawAction = typeof value.action === 'string'
    ? value.action.trim().toLowerCase()
    : (typeof value.decision === 'string' ? value.decision.trim().toLowerCase() : '')

  let decision: 'approve' | 'reject' | null = null
  if (rawAction === 'approve' || rawAction === 'approved')
    decision = 'approve'
  else if (rawAction === 'reject' || rawAction === 'rejected' || rawAction === 'ignore')
    decision = 'reject'

  if (!decision)
    return null

  const askId = typeof value.askId === 'string' ? value.askId.trim() : ''
  if (!askId)
    return null

  const operator = isRecord(body.operator)
    ? body.operator
    : (isRecord(event.operator) ? event.operator : undefined)

  const senderId = (typeof operator?.open_id === 'string' && operator.open_id.trim())
    || (typeof operator?.user_id === 'string' && operator.user_id.trim())
    || (typeof operator?.union_id === 'string' && operator.union_id.trim())
    || (typeof body.open_id === 'string' && body.open_id.trim())
    || (typeof body.user_id === 'string' && body.user_id.trim())
    || ''

  if (!senderId)
    return null

  const senderName = typeof operator?.name === 'string' && operator.name.trim()
    ? operator.name.trim()
    : undefined

  const context = isRecord(body.context)
    ? body.context
    : (isRecord(event.context) ? event.context : undefined)

  const messageId = (typeof context?.open_message_id === 'string' && context.open_message_id.trim())
    || (typeof body.open_message_id === 'string' && body.open_message_id.trim())
    || (typeof event.open_message_id === 'string' && event.open_message_id.trim())
    || undefined

  const chatId = (typeof context?.open_chat_id === 'string' && context.open_chat_id.trim())
    || (typeof body.open_chat_id === 'string' && body.open_chat_id.trim())
    || (typeof event.open_chat_id === 'string' && event.open_chat_id.trim())
    || undefined

  const actionId = (typeof header?.event_id === 'string' && header.event_id.trim())
    || (typeof event.event_id === 'string' && event.event_id.trim())
    || (typeof body.token === 'string' && body.token.trim())
    || (typeof event.token === 'string' && event.token.trim())
    || undefined

  const triggerId = typeof value.triggerId === 'string' && value.triggerId.trim() ? value.triggerId.trim() : undefined
  const threadId = typeof value.threadId === 'string' && value.threadId.trim() ? value.threadId.trim() : undefined

  return {
    ...(actionId ? { actionId } : {}),
    askId,
    decision,
    senderId,
    ...(senderName ? { senderName } : {}),
    ...(chatId ? { chatId } : {}),
    ...(messageId ? { messageId } : {}),
    ...(triggerId ? { triggerId } : {}),
    ...(threadId ? { threadId } : {}),
  }
}
