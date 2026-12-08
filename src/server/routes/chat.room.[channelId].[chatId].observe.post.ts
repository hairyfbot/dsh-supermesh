import type { ChatManualObserveResponse } from '@/service/chat.types'
import { defineHandler, getRouterParam, HTTPError } from 'h3'
import { isChatChannelId, isPrivateChatChannel } from '@/channel/chat'
import { chat } from '@/service/chat'

export default defineHandler(async (event): Promise<ChatManualObserveResponse> => {
  const channelId = getRouterParam(event, 'channelId')?.trim() ?? ''
  const rawChatId = getRouterParam(event, 'chatId') ?? ''
  let chatId: string
  try {
    chatId = decodeURIComponent(rawChatId).trim()
  }
  catch {
    chatId = rawChatId.trim()
  }
  if (!isChatChannelId(channelId) || isPrivateChatChannel(channelId))
    throw new HTTPError({ status: 400, message: 'channel_unsupported' })
  if (!chatId)
    throw new HTTPError({ status: 400, message: 'invalid_chat_id' })

  try {
    return await chat.triggerRoomObserver(channelId, chatId)
  }
  catch (error) {
    const message = error instanceof Error ? error.message : 'observer_trigger_failed'
    throw new HTTPError({ status: error instanceof TypeError ? 400 : 500, message })
  }
})
