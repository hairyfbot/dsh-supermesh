import type { ChatDriver } from '@/channel/chat/types'
import type { ChatCapability, ChatChannelId } from '@/types/chat'

const drivers = new Map<ChatChannelId, ChatDriver>()

export function registerChatDriver(driver: ChatDriver): void {
  drivers.set(driver.id, driver)
}

export function getChatDriver(id: string): ChatDriver | undefined {
  return isChatChannelId(id) ? drivers.get(id) : undefined
}

export function listChatDrivers(): ChatDriver[] {
  return [...drivers.values()]
}

export function listChatChannelIds(): ChatChannelId[] {
  if (drivers.size > 0)
    return [...drivers.keys()]
  return ['feishu', 'qq', 'wechat']
}

export function isChatChannelId(value: string): value is ChatChannelId {
  return drivers.has(value as ChatChannelId) || value === 'feishu' || value === 'qq' || value === 'wechat'
}

export function isPrivateChatChannel(id: ChatChannelId): boolean {
  const driver = drivers.get(id)
  if (driver)
    return hasDriverCapability(driver.capabilities, 'private_only')
  return id === 'wechat'
}

export function listCollaborativeChatChannelIds(): ChatChannelId[] {
  return listChatChannelIds().filter(id => !isPrivateChatChannel(id))
}

export function hasDriverCapability(
  capabilities: ReadonlySet<ChatCapability> | readonly ChatCapability[],
  capability: ChatCapability,
): boolean {
  if (capabilities instanceof Set)
    return capabilities.has(capability)
  return (capabilities as readonly ChatCapability[]).includes(capability)
}

export function listDriverCapabilities(driver: ChatDriver): ChatCapability[] {
  return [...driver.capabilities]
}
