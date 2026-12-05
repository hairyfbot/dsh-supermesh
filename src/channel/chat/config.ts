import type {
  ChatChannelConfig,
  ChatChannelId,
  ChatGroupListenMode,
  ChatGroupOverride,
  ChatObserverConfig,
  ChatObserverCriteria,
  ChatScope,
  ChatTriggerPolicy,
  PassiveTicketPolicy,
} from '@/types/chat'

export const DEFAULT_OBSERVER_CRITERIA: ChatObserverCriteria = {
  instructions: '',
  focusTopics: [],
  ignoreTopics: [],
}

export const DEFAULT_OBSERVER_CONFIG: ChatObserverConfig = {
  enabled: true,
  quietSeconds: 15,
  forceMessageCount: 30,
  forceWaitSeconds: 60,
  cooldownSeconds: 300,
  hourlyBudget: 120,
  criteria: {
    instructions: '',
    focusTopics: [],
    ignoreTopics: [],
  },
}

export const DEFAULT_CHAT_CONFIG: ChatChannelConfig = {
  directEnabled: true,
  passiveGroupEnabled: false,
  passiveIntervalSeconds: 300,
  passiveMessageCount: 20,
  passiveTicketPolicy: 'require_approval',
  groupListenMode: 'all',
  groups: [],
  access: {
    allowUsers: [],
    denyUsers: [],
  },
  observer: {
    ...DEFAULT_OBSERVER_CONFIG,
    criteria: { ...DEFAULT_OBSERVER_CRITERIA, focusTopics: [], ignoreTopics: [] },
  },
}

export interface ResolvedChatGroupPolicy extends ChatTriggerPolicy {
  defaultProjectId?: string
  observer: ChatObserverConfig
}

const MAX_PASSIVE_INTERVAL_SECONDS = 86_400
const MAX_PASSIVE_MESSAGE_COUNT = 1_000
const MAX_OBSERVER_QUIET_SECONDS = 3_600
const MAX_OBSERVER_FORCE_MESSAGE_COUNT = 1_000
const MAX_OBSERVER_FORCE_WAIT_SECONDS = 86_400
const MAX_OBSERVER_COOLDOWN_SECONDS = 86_400
const MAX_OBSERVER_HOURLY_BUDGET = 1_000
const MAX_OBSERVER_INSTRUCTIONS_LENGTH = 2_000
const MAX_OBSERVER_TOPICS = 50
const MAX_OBSERVER_TOPIC_LENGTH = 100

function normalizeNonNegativeInt(value: unknown, fallback: number, max: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value))
    return fallback
  const rounded = Math.trunc(value)
  if (rounded < 0)
    return 0
  return Math.min(rounded, max)
}

function normalizeTicketPolicy(value: unknown, fallback: PassiveTicketPolicy): PassiveTicketPolicy {
  if (value === 'auto_create' || value === 'require_approval')
    return value
  return fallback
}

function normalizeListenMode(value: unknown): ChatGroupListenMode {
  return value === 'allowlist' ? 'allowlist' : 'all'
}

function normalizeUserList(value: unknown): string[] {
  if (!Array.isArray(value))
    return []
  const seen = new Map<string, string>()
  for (const item of value) {
    if (typeof item !== 'string')
      continue
    const trimmed = item.trim()
    if (!trimmed)
      continue
    const key = trimmed.toLowerCase()
    if (!seen.has(key))
      seen.set(key, trimmed)
  }
  return [...seen.values()]
}

function normalizeTopicList(value: unknown): string[] {
  if (!Array.isArray(value))
    return []
  const seen = new Map<string, string>()
  for (const item of value) {
    if (typeof item !== 'string')
      continue
    const trimmed = item.trim().slice(0, MAX_OBSERVER_TOPIC_LENGTH)
    if (!trimmed)
      continue
    const key = trimmed.toLowerCase()
    if (!seen.has(key)) {
      seen.set(key, trimmed)
      if (seen.size >= MAX_OBSERVER_TOPICS)
        break
    }
  }
  return [...seen.values()]
}

function normalizeInstructions(value: unknown): string {
  if (typeof value !== 'string')
    return ''
  return value.trim().slice(0, MAX_OBSERVER_INSTRUCTIONS_LENGTH)
}

function normalizeObserverCriteria(value: unknown): ChatObserverCriteria {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return {
      instructions: '',
      focusTopics: [],
      ignoreTopics: [],
    }
  }
  const src = value as Record<string, unknown>
  return {
    instructions: normalizeInstructions(src.instructions),
    focusTopics: normalizeTopicList(src.focusTopics),
    ignoreTopics: normalizeTopicList(src.ignoreTopics),
  }
}

function normalizePartialObserverCriteria(value: unknown): Partial<ChatObserverCriteria> | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    return undefined
  const src = value as Record<string, unknown>
  const result: Partial<ChatObserverCriteria> = {}
  if (typeof src.instructions === 'string')
    result.instructions = normalizeInstructions(src.instructions)
  if (Array.isArray(src.focusTopics))
    result.focusTopics = normalizeTopicList(src.focusTopics)
  if (Array.isArray(src.ignoreTopics))
    result.ignoreTopics = normalizeTopicList(src.ignoreTopics)
  return Object.keys(result).length > 0 ? result : undefined
}

function normalizeObserverConfig(value: unknown): ChatObserverConfig {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return {
      ...DEFAULT_OBSERVER_CONFIG,
      criteria: { ...DEFAULT_OBSERVER_CRITERIA, focusTopics: [], ignoreTopics: [] },
    }
  }
  const src = value as Record<string, unknown>
  return {
    enabled: typeof src.enabled === 'boolean' ? src.enabled : DEFAULT_OBSERVER_CONFIG.enabled,
    quietSeconds: normalizeNonNegativeInt(src.quietSeconds, DEFAULT_OBSERVER_CONFIG.quietSeconds, MAX_OBSERVER_QUIET_SECONDS),
    forceMessageCount: normalizeNonNegativeInt(src.forceMessageCount, DEFAULT_OBSERVER_CONFIG.forceMessageCount, MAX_OBSERVER_FORCE_MESSAGE_COUNT),
    forceWaitSeconds: normalizeNonNegativeInt(src.forceWaitSeconds, DEFAULT_OBSERVER_CONFIG.forceWaitSeconds, MAX_OBSERVER_FORCE_WAIT_SECONDS),
    cooldownSeconds: normalizeNonNegativeInt(src.cooldownSeconds, DEFAULT_OBSERVER_CONFIG.cooldownSeconds, MAX_OBSERVER_COOLDOWN_SECONDS),
    hourlyBudget: normalizeNonNegativeInt(src.hourlyBudget, DEFAULT_OBSERVER_CONFIG.hourlyBudget, MAX_OBSERVER_HOURLY_BUDGET),
    criteria: normalizeObserverCriteria(src.criteria),
  }
}

function normalizeGroups(value: unknown): ChatGroupOverride[] {
  if (!Array.isArray(value))
    return []
  const byId = new Map<string, ChatGroupOverride>()
  for (const raw of value) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw))
      continue
    const item = raw as Record<string, unknown>
    const chatId = typeof item.chatId === 'string' ? item.chatId.trim() : ''
    if (!chatId)
      continue
    const override: ChatGroupOverride = { chatId }
    if (typeof item.name === 'string' && item.name.trim())
      override.name = item.name.trim()
    if (typeof item.enabled === 'boolean')
      override.enabled = item.enabled
    if (typeof item.directEnabled === 'boolean')
      override.directEnabled = item.directEnabled
    if (typeof item.passiveGroupEnabled === 'boolean')
      override.passiveGroupEnabled = item.passiveGroupEnabled
    if (typeof item.passiveIntervalSeconds === 'number' && Number.isFinite(item.passiveIntervalSeconds))
      override.passiveIntervalSeconds = normalizeNonNegativeInt(item.passiveIntervalSeconds, DEFAULT_CHAT_CONFIG.passiveIntervalSeconds, MAX_PASSIVE_INTERVAL_SECONDS)
    if (typeof item.passiveMessageCount === 'number' && Number.isFinite(item.passiveMessageCount))
      override.passiveMessageCount = normalizeNonNegativeInt(item.passiveMessageCount, DEFAULT_CHAT_CONFIG.passiveMessageCount, MAX_PASSIVE_MESSAGE_COUNT)
    if (item.passiveTicketPolicy === 'auto_create' || item.passiveTicketPolicy === 'require_approval')
      override.passiveTicketPolicy = item.passiveTicketPolicy
    if (typeof item.defaultProjectId === 'string' && item.defaultProjectId.trim())
      override.defaultProjectId = item.defaultProjectId.trim()
    const observerCriteria = normalizePartialObserverCriteria(item.observerCriteria)
    if (observerCriteria)
      override.observerCriteria = observerCriteria
    byId.set(chatId, override)
  }
  return [...byId.values()]
}

export function mergeObserverCriteria(
  base: ChatObserverCriteria,
  override?: Partial<ChatObserverCriteria>,
): ChatObserverCriteria {
  const baseInstructions = normalizeInstructions(base.instructions)
  const overrideInstructions = override?.instructions !== undefined
    ? normalizeInstructions(override.instructions)
    : ''
  let instructions = baseInstructions
  if (overrideInstructions) {
    instructions = baseInstructions && baseInstructions !== overrideInstructions
      ? `${baseInstructions}\n${overrideInstructions}`
      : overrideInstructions
  }

  const groupFocus = normalizeTopicList(override?.focusTopics ?? [])
  const groupIgnore = normalizeTopicList(override?.ignoreTopics ?? [])
  const groupFocusKeys = new Set(groupFocus.map(item => item.toLowerCase()))
  const groupIgnoreKeys = new Set(groupIgnore.map(item => item.toLowerCase()))

  const mergedFocus = normalizeTopicList([
    ...base.focusTopics.filter(item => !groupIgnoreKeys.has(item.toLowerCase())),
    ...groupFocus,
  ])
  const mergedIgnore = normalizeTopicList([
    ...base.ignoreTopics.filter(item => !groupFocusKeys.has(item.toLowerCase())),
    ...groupIgnore,
  ])

  return {
    instructions,
    focusTopics: mergedFocus,
    ignoreTopics: mergedIgnore,
  }
}

export function normalizeChatConfig(raw: unknown): ChatChannelConfig {
  if (raw === null || raw === undefined) {
    return {
      ...DEFAULT_CHAT_CONFIG,
      groups: [],
      access: { allowUsers: [], denyUsers: [] },
      observer: {
        ...DEFAULT_OBSERVER_CONFIG,
        criteria: { ...DEFAULT_OBSERVER_CRITERIA, focusTopics: [], ignoreTopics: [] },
      },
    }
  }
  if (typeof raw !== 'object' || Array.isArray(raw))
    throw new TypeError('invalid_chat_config')

  const src = raw as Record<string, unknown>
  const accessRaw = src.access && typeof src.access === 'object' && !Array.isArray(src.access)
    ? src.access as Record<string, unknown>
    : {}

  return {
    directEnabled: typeof src.directEnabled === 'boolean' ? src.directEnabled : DEFAULT_CHAT_CONFIG.directEnabled,
    passiveGroupEnabled: typeof src.passiveGroupEnabled === 'boolean' ? src.passiveGroupEnabled : DEFAULT_CHAT_CONFIG.passiveGroupEnabled,
    passiveIntervalSeconds: normalizeNonNegativeInt(src.passiveIntervalSeconds, DEFAULT_CHAT_CONFIG.passiveIntervalSeconds, MAX_PASSIVE_INTERVAL_SECONDS),
    passiveMessageCount: normalizeNonNegativeInt(src.passiveMessageCount, DEFAULT_CHAT_CONFIG.passiveMessageCount, MAX_PASSIVE_MESSAGE_COUNT),
    passiveTicketPolicy: normalizeTicketPolicy(src.passiveTicketPolicy, DEFAULT_CHAT_CONFIG.passiveTicketPolicy),
    groupListenMode: normalizeListenMode(src.groupListenMode),
    groups: normalizeGroups(src.groups),
    access: {
      allowUsers: normalizeUserList(accessRaw.allowUsers),
      denyUsers: normalizeUserList(accessRaw.denyUsers),
    },
    observer: normalizeObserverConfig(src.observer),
    ...(typeof src.updatedAt === 'string' && src.updatedAt ? { updatedAt: src.updatedAt } : {}),
  }
}

export function resolveGroupPolicy(config: ChatChannelConfig, chatId: string): ResolvedChatGroupPolicy {
  const normalizedId = chatId.trim()
  const override = config.groups.find(group => group.chatId === normalizedId)
  const baseObserver = config.observer ?? DEFAULT_OBSERVER_CONFIG
  return {
    directEnabled: override?.directEnabled ?? config.directEnabled,
    passiveGroupEnabled: override?.passiveGroupEnabled ?? config.passiveGroupEnabled,
    passiveIntervalSeconds: override?.passiveIntervalSeconds ?? config.passiveIntervalSeconds,
    passiveMessageCount: override?.passiveMessageCount ?? config.passiveMessageCount,
    passiveTicketPolicy: override?.passiveTicketPolicy ?? config.passiveTicketPolicy,
    ...(override?.defaultProjectId ? { defaultProjectId: override.defaultProjectId } : {}),
    observer: {
      ...baseObserver,
      criteria: mergeObserverCriteria(
        baseObserver.criteria ?? DEFAULT_OBSERVER_CRITERIA,
        override?.observerCriteria,
      ),
    },
  }
}

export interface ChatAccessDecision {
  allowed: boolean
  denied: boolean
  reason?: 'user_denied' | 'user_not_allowed'
}

export function checkUserAccess(config: ChatChannelConfig, userId: string): ChatAccessDecision {
  const normalized = userId.trim().toLowerCase()
  if (!normalized)
    return { allowed: false, denied: false, reason: 'user_not_allowed' }
  if (config.access.denyUsers.some(entry => entry.trim().toLowerCase() === normalized))
    return { allowed: false, denied: true, reason: 'user_denied' }
  if (config.access.allowUsers.length > 0 && !config.access.allowUsers.some(entry => entry.trim().toLowerCase() === normalized))
    return { allowed: false, denied: false, reason: 'user_not_allowed' }
  return { allowed: true, denied: false }
}

export function isGroupListened(config: ChatChannelConfig, chatId: string): boolean {
  const normalizedId = chatId.trim()
  if (!normalizedId)
    return false
  const override = config.groups.find(group => group.chatId === normalizedId)
  if (config.groupListenMode === 'allowlist')
    return Boolean(override && override.enabled !== false)
  return override ? override.enabled !== false : true
}

export function isApprovalAllowed(config: ChatChannelConfig, userId: string): boolean {
  return checkUserAccess(config, userId).allowed
}

export function extractChatScopeAndId(channelId: ChatChannelId, threadIdOrRefId: string): { scope: ChatScope, chatId: string } {
  const prefix = `${channelId}:`
  const refId = threadIdOrRefId.startsWith(prefix) ? threadIdOrRefId.slice(prefix.length) : threadIdOrRefId
  if (channelId === 'feishu') {
    if (refId.startsWith('dm:'))
      return { scope: 'direct', chatId: refId.slice(3) }
    const sep = refId.indexOf(':')
    return { scope: 'group', chatId: sep >= 0 ? refId.slice(0, sep) : refId }
  }
  if (refId.startsWith('c2c:'))
    return { scope: 'direct', chatId: refId.slice(4) }
  if (refId.startsWith('dm:'))
    return { scope: 'direct', chatId: refId.slice(3) }
  if (refId.startsWith('group:'))
    return { scope: 'group', chatId: refId.slice(6) }
  return { scope: 'group', chatId: refId }
}
