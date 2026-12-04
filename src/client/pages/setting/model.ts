import type { GetApiSupermeshAgentModelResponse } from '@/client/apis/index.type'

export type RoleModels = GetApiSupermeshAgentModelResponse
export type RoleName = keyof RoleModels
export type RoleModelEntry = RoleModels[RoleName]

export interface AgentSettingsDraft {
  models: RoleModels
  workerPreset: string | null
}

export function sameRoleModel(left: RoleModelEntry, right: RoleModelEntry): boolean {
  return left === right || (left !== null && right !== null
    && left.provider === right.provider && left.model === right.model && left.reasoningEffort === right.reasoningEffort)
}

export function sameAgentSettings(left: AgentSettingsDraft, right: AgentSettingsDraft): boolean {
  return left.workerPreset === right.workerPreset
    && (Object.keys(left.models) as RoleName[]).every(role => sameRoleModel(left.models[role], right.models[role]))
}

export function copyAgentSettings(value: AgentSettingsDraft): AgentSettingsDraft {
  return { models: { ...value.models }, workerPreset: value.workerPreset }
}
