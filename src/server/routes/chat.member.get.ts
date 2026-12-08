import type { ChatMemberListResult } from '@/service/chat.types'
import { defineHandler, getQuery, HTTPError } from 'h3'
import { isChatChannelId, isPrivateChatChannel } from '@/channel/chat'
import { chat } from '@/service/chat'

export default defineHandler(async (event): Promise<ChatMemberListResult> => {
  const query = getQuery<{ channel?: string }>(event)
  const channelId = query.channel?.trim() ?? ''
  if (!isChatChannelId(channelId) || isPrivateChatChannel(channelId))
    throw new HTTPError({ status: 400, message: 'channel_unsupported' })
  return chat.listMembers(channelId)
})
