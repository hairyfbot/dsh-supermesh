import type { ReactNode } from 'react'
import { ChatDetail } from '@/client/pages/channel/detail/components/chat'

export function QqDetail(): ReactNode {
  return <ChatDetail key="qq" kind="qq" />
}
