import type { ReactNode } from 'react'
import { ChatDetail } from '@/client/pages/channel/detail/components/chat'

export function FeishuDetail(): ReactNode {
  return <ChatDetail key="feishu" kind="feishu" />
}
