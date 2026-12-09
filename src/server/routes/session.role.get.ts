import { defineHandler } from 'h3'
import { db } from '@/database'
import { storage } from '@/storage'
import { orchestratorId } from '@/storage/orchestrator'

export default defineHandler(async () => {
  const [mainSessionId, projects, supervisors, workerSessionIds] = await Promise.all([
    orchestratorId(() => storage.getItem<string>('orchestrator.id')),
    db.project.listAll(),
    db.supervisor.listByStatus('active'),
    db.worker.listSessionIds(),
  ])
  return {
    sessions: [
      ...(mainSessionId ? [{ sessionId: mainSessionId, role: 'main' as const }] : []),
      ...projects.flatMap(project => project.orchestratorSessionId ? [{ sessionId: project.orchestratorSessionId, role: 'project' as const }] : []),
      ...supervisors.flatMap(supervisor => supervisor.sessionId ? [{ sessionId: supervisor.sessionId, role: 'supervisor' as const }] : []),
      ...workerSessionIds.map(sessionId => ({ sessionId, role: 'worker' as const })),
    ],
  }
})
