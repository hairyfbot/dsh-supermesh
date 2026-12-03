import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { db } from '@/database'
import { forge } from '@/service/forge'

const projectId = 'p-forge-bind'
const ticketId = 'T-901'
const threadId = 'github:omdsh-dev/dsh-supermesh:4242'
const url = 'https://github.com/omdsh-dev/dsh-supermesh/pull/4242'
const at = '2026-12-03T00:00:00.000Z'

async function cleanup(): Promise<void> {
  await db.deleteFrom('ticket_thread').where('ticketId', '=', ticketId).execute()
  await db.deleteFrom('thread').where('id', '=', threadId).execute()
  await db.deleteFrom('ticket').where('id', '=', ticketId).execute()
  await db.deleteFrom('project').where('id', '=', projectId).execute()
}

beforeEach(async () => {
  await cleanup()
  await db.insertInto('channel').values({ id: 'github', name: 'GitHub', enabled: 1, host: null, createdAt: at }).onConflict(oc => oc.column('id').doNothing()).execute()
  await db.insertInto('project').values({ id: projectId, name: projectId, workspaceId: 'w-forge-bind', directory: '/repo/forge-bind', remoteUrl: 'https://github.com/omdsh-dev/dsh-supermesh', enabled: 1, orchestratorSessionId: null, createdAt: at, updatedAt: at }).execute()
  await db.insertInto('ticket').values({ id: ticketId, projectId, channelId: 'github', title: 'report 兜底挂票', description: null, status: 'running', createdAt: at, updatedAt: at, startedAt: null, endedAt: null, prUrl: null, prState: null, ciState: null, paused: 0, prepareError: null }).execute()
})

afterEach(cleanup)

describe('report 带上的变更请求地址', () => {
  it('把属于项目仓库的 PR 挂到票上并订阅话题', async () => {
    expect(await forge.bind(ticketId, url)).toBe(true)
    expect((await db.ticket.findById(ticketId))?.prUrl).toBe(url)
    expect((await db.ticketThread.listByTicket(ticketId)).map(link => link.threadId)).toEqual([threadId])
    expect((await db.thread.findById(threadId))?.url).toBe(url)
  })

  it('拒绝别的仓库的 PR，票保持未绑定', async () => {
    expect(await forge.bind(ticketId, 'https://github.com/other/repo/pull/4242')).toBe(false)
    expect((await db.ticket.findById(ticketId))?.prUrl).toBeNull()
    expect(await db.ticketThread.listByTicket(ticketId)).toEqual([])
  })

  it('拒绝 issue 地址，只认变更请求', async () => {
    expect(await forge.bind(ticketId, 'https://github.com/omdsh-dev/dsh-supermesh/issues/103')).toBe(false)
    expect((await db.ticket.findById(ticketId))?.prUrl).toBeNull()
  })

  it('票已经结束时不再挂', async () => {
    await db.ticket.finish(ticketId, 'completed', at, at)
    expect(await forge.bind(ticketId, url)).toBe(false)
    expect((await db.ticket.findById(ticketId))?.prUrl).toBeNull()
  })

  it('重复带同一个地址是幂等的', async () => {
    expect(await forge.bind(ticketId, url)).toBe(true)
    expect(await forge.bind(ticketId, url)).toBe(true)
    expect((await db.ticketThread.listByTicket(ticketId)).length).toBe(1)
  })
})
