import type { UpdateChatObserverCriteriaInput, UpdateChatObserverCriteriaResult } from '@/service/chat.types'
import { defineHandler, HTTPError, readBody } from 'h3'
import { chat } from '@/service/chat'

export type PatchChatObserverCriteriaBody = Omit<UpdateChatObserverCriteriaInput, 'actor'>

export default defineHandler(async (event): Promise<UpdateChatObserverCriteriaResult> => {
  const body = await readBody<PatchChatObserverCriteriaBody>(event)
  if (!body || typeof body !== 'object' || Array.isArray(body))
    throw new HTTPError({ status: 400, message: 'invalid_observer_criteria' })

  try {
    return await chat.updateObserverCriteria({
      ...body,
      actor: 'human',
    })
  }
  catch (error) {
    const allowed = [
      'channel_unsupported',
      'invalid_observer_criteria',
      'invalid_thread_id',
      'invalid_group_target',
      'conflicting_channel_id',
      'conflicting_topic_operations',
    ]
    const message = error instanceof Error && allowed.includes(error.message)
      ? error.message
      : 'observer_criteria_update_failed'
    throw new HTTPError({ status: error instanceof TypeError ? 400 : 500, message })
  }
})
