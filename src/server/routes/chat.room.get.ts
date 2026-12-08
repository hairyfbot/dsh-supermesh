import type { ChatRoomListResult } from '@/service/chat.types'
import type { ChatChannelId, ChatScope } from '@/types/chat'
import { defineHandler, getQuery, HTTPError } from 'h3'
import { isChatChannelId, isPrivateChatChannel } from '@/channel/chat'
import { chat } from '@/service/chat'

export default defineHandler(async (event): Promise<ChatRoomListResult> => {
  const query = getQuery<{ channel?: string, scope?: string, query?: string }>(event)
  const rawChannel = query.channel?.trim()
  let channelId: ChatChannelId | undefined
  if (rawChannel && rawChannel !== 'all') {
    if (!isChatChannelId(rawChannel) || isPrivateChatChannel(rawChannel))
      throw new HTTPError({ status: 400, message: 'channel_unsupported' })
    channelId = rawChannel
  }
  const rawScope = query.scope?.trim()
  const scope: ChatScope | 'all' = rawScope === 'direct' || rawScope === 'all' ? rawScope : 'group'
  return chat.listRooms({
    ...(channelId ? { channelId } : {}),
    scope,
    ...(query.query ? { query: query.query } : {}),
  })
})
