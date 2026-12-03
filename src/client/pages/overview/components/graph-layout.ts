import type { } from '@deepseek-ai/dsh-client-ui-workspace/client'
import type { GetApiSupermeshEdgeResponse, GetApiSupermeshGroupResponse, GetApiSupermeshNodeResponse } from '@/client/apis/index.type'
import type { AgentGraphNode, GraphNode } from '@/client/types'
import { AGENT_GRAPH } from '@/client/config/constants'

export type GraphGroup = GetApiSupermeshGroupResponse[number]
export interface GraphInput { nodes: GetApiSupermeshNodeResponse, edges: GetApiSupermeshEdgeResponse, groups: GetApiSupermeshGroupResponse }
export interface GraphViewState { zoom: number, x: number, y: number }

const ROOT_X = 36
const PROJECT_X = 276
const TASK_X = 536
const COL_STEP = AGENT_GRAPH.nodeWidth + 24
const ROW_STEP = AGENT_GRAPH.nodeHeight + 28
const PROJECT_GAP = 28
const TOP_PAD = 44

function ticketRank(status: string): number {
  if (status === 'running')
    return 0
  if (status === 'error' || status === 'paused')
    return 1
  if (status === 'review')
    return 2
  if (status === 'queued')
    return 3
  if (status === 'idle')
    return 4
  return 5
}

export function taskGridColumns(totalTickets: number): number {
  if (totalTickets <= 5)
    return 1
  if (totalTickets <= 12)
    return 2
  if (totalTickets <= 24)
    return 3
  if (totalTickets <= 40)
    return 4
  return 5
}

export function layoutGraph({ nodes, groups }: GraphInput): GraphNode[] {
  const positions = new Map<string, { x: number, y: number }>()
  const membership = (id: string) => groups.filter(group => group.nodeIds.includes(id)).map(group => group.id).sort().join('|')
  const projects = nodes.filter(node => node.kind === 'project').sort((a, b) => membership(a.id).localeCompare(membership(b.id)))
  const tickets = nodes.filter(node => node.kind === 'ticket')
  const cols = taskGridColumns(tickets.length)
  let currentY = TOP_PAD

  const placeTickets = (list: typeof tickets) => {
    const withWorkers: { ticket: (typeof tickets)[number], workers: typeof nodes }[] = []
    const plain: typeof tickets = []
    for (const ticket of list) {
      const workers = nodes.filter(node => node.kind === 'worker' && node.ticketId === ticket.ticketId)
      if (workers.length)
        withWorkers.push({ ticket, workers })
      else
        plain.push(ticket)
    }
    withWorkers.sort((a, b) => ticketRank(a.ticket.status) - ticketRank(b.ticket.status))
    plain.sort((a, b) => ticketRank(a.status) - ticketRank(b.status))

    for (const { ticket, workers } of withWorkers) {
      positions.set(ticket.id, { x: TASK_X, y: currentY })
      for (const [index, worker] of workers.entries())
        positions.set(worker.id, { x: TASK_X + COL_STEP, y: currentY + index * ROW_STEP })
      currentY += Math.max(1, workers.length) * ROW_STEP
    }

    if (plain.length) {
      for (const [index, ticket] of plain.entries()) {
        const col = index % cols
        const row = Math.floor(index / cols)
        positions.set(ticket.id, { x: TASK_X + col * COL_STEP, y: currentY + row * ROW_STEP })
      }
      currentY += Math.ceil(plain.length / cols) * ROW_STEP
    }
  }

  for (const project of projects) {
    const blockTop = currentY
    const projectTickets = tickets.filter(node => node.projectId === project.projectId)
    placeTickets(projectTickets)
    const blockBottom = currentY > blockTop ? currentY - (ROW_STEP - AGENT_GRAPH.nodeHeight) : blockTop + AGENT_GRAPH.nodeHeight
    if (currentY === blockTop)
      currentY += ROW_STEP
    positions.set(project.id, { x: PROJECT_X, y: blockTop + (blockBottom - blockTop - AGENT_GRAPH.nodeHeight) / 2 })
    currentY += PROJECT_GAP
  }

  const orphanTickets = tickets.filter(node => !positions.has(node.id))
  if (orphanTickets.length)
    placeTickets(orphanTickets)

  for (const node of nodes) {
    if (positions.has(node.id) || node.kind === 'channel' || node.kind === 'orchestrator')
      continue
    positions.set(node.id, { x: node.kind === 'worker' ? TASK_X + COL_STEP : TASK_X, y: currentY })
    currentY += ROW_STEP
  }

  const bodyCoords = [...positions.values()]
  const minBodyY = bodyCoords.length ? Math.min(...bodyCoords.map(pos => pos.y)) : 180
  const maxBodyY = bodyCoords.length ? Math.max(...bodyCoords.map(pos => pos.y + AGENT_GRAPH.nodeHeight)) : 280
  const centerY = (minBodyY + maxBodyY - AGENT_GRAPH.nodeHeight) / 2
  const orchestratorY = Math.max(156, centerY)
  positions.set('channel', { x: ROOT_X, y: orchestratorY - 116 })
  positions.set('orchestrator', { x: ROOT_X, y: orchestratorY })

  return nodes.map(node => ({
    id: node.id,
    kind: node.kind === 'project' ? 'route' : node.kind === 'ticket' ? 'task' : node.kind === 'worker' ? 'session' : node.kind === 'channel' ? 'channel' : 'orchestrator',
    label: node.kind === 'project' ? 'graphRoute' : node.kind === 'ticket' ? 'graphTask' : node.kind === 'worker' ? 'graphSession' : node.kind === 'channel' ? 'graphChannel' : 'graphOrchestrator',
    subtitle: node.kind === 'ticket' ? node.ticketId ?? node.label ?? undefined : node.kind === 'orchestrator' ? undefined : node.label ?? undefined,
    taskId: node.ticketId ?? undefined,
    sessionId: node.sessionId,
    status: node.status,
    waiting: node.kind === 'worker' && node.status === 'queued',
    ...positions.get(node.id)!,
  }))
}

export function graphBounds(nodes: readonly AgentGraphNode[]) {
  if (!nodes.length)
    return { width: AGENT_GRAPH.width, height: AGENT_GRAPH.height }
  const maxX = Math.max(...nodes.map(node => node.x + AGENT_GRAPH.nodeWidth)) + 48
  const maxY = Math.max(...nodes.map(node => node.y + AGENT_GRAPH.nodeHeight)) + 48
  return {
    width: Math.max(AGENT_GRAPH.width, maxX),
    height: Math.max(AGENT_GRAPH.height, maxY),
  }
}

export function graphViewport(nodes: readonly AgentGraphNode[], view: GraphViewState) {
  const bounds = graphBounds(nodes)
  const width = bounds.width / view.zoom
  const height = bounds.height / view.zoom
  return { left: (bounds.width - width) / 2 + view.x, top: (bounds.height - height) / 2 + view.y, width, height }
}

export function zoomViewportAt(
  bounds: { width: number, height: number },
  view: GraphViewState,
  targetZoom: number,
  pointer: { x: number, y: number },
  rect: { width: number, height: number },
): GraphViewState {
  const nextZoom = Math.max(AGENT_GRAPH.zoomMin, Math.min(AGENT_GRAPH.zoomMax, targetZoom))
  if (nextZoom === view.zoom || rect.width <= 0 || rect.height <= 0)
    return { ...view, zoom: nextZoom }

  const curW = bounds.width / view.zoom
  const curH = bounds.height / view.zoom
  const curLeft = (bounds.width - curW) / 2 + view.x
  const curTop = (bounds.height - curH) / 2 + view.y
  const curScale = Math.min(rect.width / curW, rect.height / curH)
  const curOffsetX = (rect.width - curW * curScale) / 2
  const curOffsetY = (rect.height - curH * curScale) / 2
  const worldX = curLeft + (pointer.x - curOffsetX) / curScale
  const worldY = curTop + (pointer.y - curOffsetY) / curScale

  const nextW = bounds.width / nextZoom
  const nextH = bounds.height / nextZoom
  const nextScale = Math.min(rect.width / nextW, rect.height / nextH)
  const nextOffsetX = (rect.width - nextW * nextScale) / 2
  const nextOffsetY = (rect.height - nextH * nextScale) / 2
  const nextLeft = worldX - (pointer.x - nextOffsetX) / nextScale
  const nextTop = worldY - (pointer.y - nextOffsetY) / nextScale

  return {
    zoom: nextZoom,
    x: nextLeft - (bounds.width - nextW) / 2,
    y: nextTop - (bounds.height - nextH) / 2,
  }
}
