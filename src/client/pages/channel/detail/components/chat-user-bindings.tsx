import type { ReactNode } from 'react'
import type { ChatMemberOption } from '@/client/pages/channel/detail/components/chat-user-list'
import type { ChatUserBinding } from '@/types/chat'
import { Button, IconPlusOutlineRegular, Input } from '@deepseek-ai/dsh-client-ui-primitives'
import { useId } from 'react'
import { useTranslation } from '@/client/hooks/use-translation'
import { ChatUserList, isValidChatUserId } from '@/client/pages/channel/detail/components/chat-user-list'

const MAX_BINDINGS = 200
const MAX_ACCOUNT_LENGTH = 128

export interface ChatUserBindingDraft {
  key: string
  account: string
  userIds: string[]
}

let bindingDraftCounter = 0
function nextBindingKey(): string {
  bindingDraftCounter += 1
  return `binding-${bindingDraftCounter}`
}

export function isValidAccountName(value: string): boolean {
  const trimmed = value.trim()
  return trimmed.length > 0 && trimmed.length <= MAX_ACCOUNT_LENGTH && !/[\s,]/.test(trimmed)
}

export function toBindingDrafts(bindings?: readonly ChatUserBinding[]): ChatUserBindingDraft[] {
  return (bindings ?? []).map((item, index) => ({
    key: `saved-${index}-${item.account}`,
    account: item.account,
    userIds: [...item.userIds],
  }))
}

export function areBindingDraftsValid(rows: readonly ChatUserBindingDraft[]): boolean {
  if (rows.length > MAX_BINDINGS)
    return false
  const seenAccounts = new Set<string>()
  const seenIds = new Set<string>()
  for (const row of rows) {
    const account = row.account.trim()
    if (!isValidAccountName(account))
      return false
    const accountKey = account.toLowerCase()
    if (seenAccounts.has(accountKey))
      return false
    seenAccounts.add(accountKey)

    const userIds = row.userIds.map(item => item.trim()).filter(Boolean)
    if (userIds.length === 0)
      return false
    for (const userId of userIds) {
      if (!isValidChatUserId(userId))
        return false
      const idKey = userId.toLowerCase()
      if (seenIds.has(idKey))
        return false
      seenIds.add(idKey)
    }
  }
  return true
}

export function fromBindingDrafts(rows: readonly ChatUserBindingDraft[]): ChatUserBinding[] {
  return rows
    .map(row => ({
      account: row.account.trim(),
      userIds: row.userIds.map(item => item.trim()).filter(Boolean),
    }))
    .filter(row => row.account.length > 0 && row.userIds.length > 0)
}

export function ChatUserBindings({
  rows,
  members,
  disabled,
  onChange,
}: {
  rows: ChatUserBindingDraft[]
  members: readonly ChatMemberOption[]
  disabled: boolean
  onChange: (next: ChatUserBindingDraft[]) => void
}): ReactNode {
  const { t } = useTranslation()
  const baseId = useId()

  const addRow = (): void => {
    onChange([
      ...rows,
      {
        key: nextBindingKey(),
        account: '',
        userIds: [],
      },
    ])
  }

  const updateRow = (key: string, patch: Partial<ChatUserBindingDraft>): void => {
    onChange(rows.map(row => (row.key === key ? { ...row, ...patch } : row)))
  }

  const removeRow = (key: string): void => {
    onChange(rows.filter(row => row.key !== key))
  }

  return (
    <div className="flex flex-col gap-2.5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <h4 className="m-0 text-[13px] leading-5 font-medium text-(--dsw-alias-label-primary)">{t('channelChatBindingsTitle')}</h4>
          <p id={`${baseId}-help`} className="m-0 mt-0.5 text-xs leading-5 text-(--dsw-alias-label-secondary)">{t('channelChatBindingsHelp')}</p>
        </div>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={disabled || rows.length >= MAX_BINDINGS}
          onClick={addRow}
        >
          <IconPlusOutlineRegular size={12} />
          <span>{t('channelChatBindingAdd')}</span>
        </Button>
      </div>

      {rows.length === 0
        ? (
            <p className="m-0 rounded-xl border border-dashed border-(--dsw-alias-border-l3) px-3.5 py-2.5 text-xs leading-5 text-(--dsw-alias-label-tertiary)">
              {t('channelChatBindingsEmpty')}
            </p>
          )
        : (
            <div className="flex flex-col gap-2.5">
              {rows.map((row) => {
                const accountTrimmed = row.account.trim()
                const accountDuplicate = Boolean(
                  accountTrimmed
                  && rows.some(other => other.key !== row.key && other.account.trim().toLowerCase() === accountTrimmed.toLowerCase()),
                )
                const accountInvalid = !isValidAccountName(row.account) || accountDuplicate
                const otherBoundIds = new Set<string>()
                for (const other of rows) {
                  if (other.key === row.key)
                    continue
                  for (const userId of other.userIds) {
                    const key = userId.trim().toLowerCase()
                    if (key)
                      otherBoundIds.add(key)
                  }
                }
                const rowIdsId = `${baseId}-${row.key}-ids`
                const rowAccountId = `${baseId}-${row.key}-account`

                return (
                  <div
                    key={row.key}
                    className="flex flex-col gap-2.5 rounded-xl border border-(--dsw-alias-border-l3) bg-(--dsw-alias-card-fill) p-3"
                  >
                    <div className="flex flex-wrap items-end justify-between gap-2.5">
                      <div className="flex min-w-44 flex-1 flex-col gap-1">
                        <label htmlFor={rowAccountId} className="text-[11px] font-medium text-(--dsw-alias-label-secondary)">
                          {t('channelChatBindingAccountLabel')}
                        </label>
                        <Input
                          id={rowAccountId}
                          value={row.account}
                          disabled={disabled}
                          aria-invalid={accountInvalid}
                          placeholder={t('channelChatBindingAccountPlaceholder')}
                          autoComplete="off"
                          spellCheck={false}
                          maxLength={MAX_ACCOUNT_LENGTH}
                          className="!text-xs"
                          onChange={event => updateRow(row.key, { account: event.target.value })}
                        />
                      </div>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        disabled={disabled}
                        onClick={() => removeRow(row.key)}
                      >
                        {t('channelChatBindingRemove')}
                      </Button>
                    </div>

                    <div className="flex flex-col gap-1">
                      <span className="text-[11px] font-medium text-(--dsw-alias-label-secondary)">
                        {t('channelChatBindingIdsLabel')}
                      </span>
                      <ChatUserList
                        id={rowIdsId}
                        value={row.userIds}
                        disabled={disabled}
                        describedBy={`${baseId}-help`}
                        members={members}
                        placeholder={t('channelChatBindingIdPlaceholder')}
                        pickMode="member_id"
                        excludedMemberIds={otherBoundIds}
                        onSelectMember={(member, nextUserIds) => {
                          if (!row.account.trim() && member.senderName !== member.senderId && isValidAccountName(member.senderName))
                            updateRow(row.key, { account: member.senderName, userIds: nextUserIds })
                          else
                            updateRow(row.key, { userIds: nextUserIds })
                        }}
                        onChange={userIds => updateRow(row.key, { userIds })}
                      />
                    </div>
                  </div>
                )
              })}
            </div>
          )}
    </div>
  )
}
