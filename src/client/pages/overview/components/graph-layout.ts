import type { } from '@deepseek-ai/dsh-client-ui-workspace/client'
import type { GetApiSupermeshEdgeResponse, GetApiSupermeshGroupResponse, GetApiSupermeshNodeResponse } from '@/client/apis/index.type'
import type { AgentGraphEdge, AgentGraphNode, GraphNode } from '@/client/types'
import { AGENT_GRAPH } from '@/client/config/constants'

export type GraphGroup = GetApiSupermeshGroupResponse[number]
export interface GraphInput { nodes: GetApiSupermeshNodeResponse, edges: GetApiSupermeshEdgeResponse, groups: GetApiSupermeshGroupResponse }
export interface GraphViewState { zoom: number, x: number, y: number }

export interface GraphContainer {
  id: string
  sourceId: string
  stackKey: string
  kind: 'task' | 'session'
  count: number
  x: number
  y: number
  width: number
  height: number
}

export interface GraphLayoutResult {
  nodes: GraphNode[]
  edges: AgentGraphEdge[]
  containers: GraphContainer[]
}

const ROOT_X = 36
const PROJECT_X = 288
const TASK_X = 560
const WORKER_X = 832
const ROW_STEP = AGENT_GRAPH.nodeHeight + 24
const PROJECT_GAP = 40
const TOP_PAD = 44

const CONTAINER_PAD_X = 16
const CONTAINER_HEADER = 36
const CONTAINER_PAD_BOTTOM = 16
const GRID_GAP_X = 18
const GRID_GAP_Y = 16

const TASK_COLLAPSE_THRESHOLD = 3
const TASK_VISIBLE_COUNT = 2
const WORKER_COLLAPSE_THRESHOLD = 3
const WORKER_VISIBLE_COUNT = 2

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

function workerRank(status: string): number {
  if (status === 'running')
    return 0
  if (status === 'queued')
    return 1
  return 2
}

function toGraphNode(node: GetApiSupermeshNodeResponse[number], pos: { x: number, y: number }): GraphNode {
  return {
    id: node.id,
    kind: node.kind === 'project' ? 'route' : node.kind === 'ticket' ? 'task' : node.kind === 'worker' ? 'session' : node.kind === 'channel' ? 'channel' : 'orchestrator',
    label: node.kind === 'project' ? 'graphRoute' : node.kind === 'ticket' ? 'graphTask' : node.kind === 'worker' ? 'graphSession' : node.kind === 'channel' ? 'graphChannel' : 'graphOrchestrator',
    subtitle: node.kind === 'ticket' ? node.ticketId ?? node.label ?? undefined : node.kind === 'orchestrator' ? undefined : node.label ?? undefined,
    taskId: node.ticketId ?? undefined,
    sessionId: node.sessionId,
    status: node.status,
    waiting: node.kind === 'worker' && node.status === 'queued',
    x: pos.x,
    y: pos.y,
  }
}

export function layoutGraph(
  { nodes, edges, groups }: GraphInput,
  expanded: ReadonlySet<string> = new Set(),
): GraphLayoutResult {
  const placedNodes: GraphNode[] = []
  const placedIds = new Set<string>()
  const containers: GraphContainer[] = []
  const layoutEdges: AgentGraphEdge[] = []

  const addNode = (node: GraphNode) => {
    placedNodes.push(node)
    placedIds.add(node.id)
  }

  const workersOf = (ticketId: string | null) =>
    nodes
      .filter(node => node.kind === 'worker' && node.ticketId === ticketId)
      .sort((a, b) => workerRank(a.status) - workerRank(b.status))

  const placeWorkerGroup = (ticketId: string, ticketNodeId: string, startX: number, startY: number): number => {
    const workers = workersOf(ticketId)
    if (!workers.length)
      return AGENT_GRAPH.nodeHeight

    if (workers.length > WORKER_COLLAPSE_THRESHOLD && expanded.has(ticketNodeId)) {
      const cols = Math.min(2, workers.length)
      const rows = Math.ceil(workers.length / cols)
      const boxW = CONTAINER_PAD_X * 2 + cols * AGENT_GRAPH.nodeWidth + (cols - 1) * GRID_GAP_X
      const boxH = CONTAINER_HEADER + rows * AGENT_GRAPH.nodeHeight + (rows - 1) * GRID_GAP_Y + CONTAINER_PAD_BOTTOM
      const containerId = `container:${ticketNodeId}`
      containers.push({
        id: containerId,
        sourceId: ticketNodeId,
        stackKey: ticketNodeId,
        kind: 'session',
        count: workers.length,
        x: startX,
        y: startY,
        width: boxW,
        height: boxH,
      })
      for (const [index, worker] of workers.entries()) {
        const col = index % cols
        const row = Math.floor(index / cols)
        addNode(toGraphNode(worker, {
          x: startX + CONTAINER_PAD_X + col * (AGENT_GRAPH.nodeWidth + GRID_GAP_X),
          y: startY + CONTAINER_HEADER + row * (AGENT_GRAPH.nodeHeight + GRID_GAP_Y),
        }))
      }
      layoutEdges.push({ source: ticketNodeId, target: containerId, kind: 'flow' })
      return boxH
    }

    if (workers.length > WORKER_COLLAPSE_THRESHOLD) {
      const visible = workers.slice(0, WORKER_VISIBLE_COUNT)
      const hiddenCount = workers.length - visible.length
      for (const [index, worker] of visible.entries()) {
        addNode(toGraphNode(worker, { x: startX, y: startY + index * ROW_STEP }))
        layoutEdges.push({ source: ticketNodeId, target: worker.id, kind: 'flow' })
      }
      const stackId = `stack:${ticketNodeId}`
      addNode({
        id: stackId,
        kind: 'stack',
        label: 'graphStackSessions',
        status: 'idle',
        sessionId: null,
        stackKey: ticketNodeId,
        stackTarget: 'session',
        stackCount: hiddenCount,
        x: startX,
        y: startY + visible.length * ROW_STEP,
      })
      layoutEdges.push({ source: ticketNodeId, target: stackId, kind: 'flow' })
      return (visible.length + 1) * ROW_STEP - (ROW_STEP - AGENT_GRAPH.nodeHeight)
    }

    for (const [index, worker] of workers.entries()) {
      addNode(toGraphNode(worker, { x: startX, y: startY + index * ROW_STEP }))
      layoutEdges.push({ source: ticketNodeId, target: worker.id, kind: 'flow' })
    }
    return workers.length * ROW_STEP - (ROW_STEP - AGENT_GRAPH.nodeHeight)
  }

  const membership = (id: string) => groups.filter(group => group.nodeIds.includes(id)).map(group => group.id).sort().join('|')
  const projects = nodes.filter(node => node.kind === 'project').sort((a, b) => membership(a.id).localeCompare(membership(b.id)))
  const tickets = nodes.filter(node => node.kind === 'ticket')

  let currentY = TOP_PAD

  const sortTickets = (list: typeof tickets) =>
    [...list].sort((a, b) => {
      const aw = workersOf(a.ticketId).length > 0 ? 0 : 1
      const bw = workersOf(b.ticketId).length > 0 ? 0 : 1
      if (aw !== bw)
        return aw - bw
      return ticketRank(a.status) - ticketRank(b.status)
    })

  for (const project of projects) {
    const projectTickets = sortTickets(tickets.filter(node => node.projectId === project.projectId))
    const blockTop = currentY
    let blockHeight: number = AGENT_GRAPH.nodeHeight

    if (projectTickets.length > TASK_COLLAPSE_THRESHOLD && expanded.has(project.id)) {
      const withWorkers = projectTickets.filter(ticket => workersOf(ticket.ticketId).length > 0)
      const plain = projectTickets.filter(ticket => workersOf(ticket.ticketId).length === 0)
      const cols = Math.min(3, Math.max(2, Math.ceil(Math.sqrt(plain.length))))
      const innerStartX = TASK_X + CONTAINER_PAD_X
      let innerY = blockTop + CONTAINER_HEADER

      let maxRight = innerStartX + (plain.length ? Math.min(cols, plain.length) : 1) * AGENT_GRAPH.nodeWidth + (plain.length ? (Math.min(cols, plain.length) - 1) * GRID_GAP_X : 0)

      for (const ticket of withWorkers) {
        addNode(toGraphNode(ticket, { x: innerStartX, y: innerY }))
        const workerStartX = innerStartX + AGENT_GRAPH.nodeWidth + 72
        const usedH = placeWorkerGroup(ticket.ticketId ?? '', ticket.id, workerStartX, innerY)
        const workerContainers = containers.filter(c => c.sourceId === ticket.id)
        const workerRight = workerContainers.length
          ? Math.max(...workerContainers.map(c => c.x + c.width))
          : workerStartX + AGENT_GRAPH.nodeWidth
        maxRight = Math.max(maxRight, workerRight)
        innerY += Math.max(AGENT_GRAPH.nodeHeight, usedH) + GRID_GAP_Y
      }

      if (plain.length) {
        for (const [index, ticket] of plain.entries()) {
          const col = index % cols
          const row = Math.floor(index / cols)
          addNode(toGraphNode(ticket, {
            x: innerStartX + col * (AGENT_GRAPH.nodeWidth + GRID_GAP_X),
            y: innerY + row * (AGENT_GRAPH.nodeHeight + GRID_GAP_Y),
          }))
        }
        const rows = Math.ceil(plain.length / cols)
        innerY += rows * AGENT_GRAPH.nodeHeight + (rows - 1) * GRID_GAP_Y
      }
      else if (withWorkers.length) {
        innerY -= GRID_GAP_Y
      }

      const boxW = maxRight - TASK_X + CONTAINER_PAD_X
      const boxH = innerY - blockTop + CONTAINER_PAD_BOTTOM
      const containerId = `container:${project.id}`
      containers.push({
        id: containerId,
        sourceId: project.id,
        stackKey: project.id,
        kind: 'task',
        count: projectTickets.length,
        x: TASK_X,
        y: blockTop,
        width: boxW,
        height: boxH,
      })
      layoutEdges.push({ source: project.id, target: containerId, kind: 'flow' })
      blockHeight = boxH
    }
    else if (projectTickets.length > TASK_COLLAPSE_THRESHOLD) {
      const visible = projectTickets.slice(0, TASK_VISIBLE_COUNT)
      const hiddenCount = projectTickets.length - visible.length
      let y = blockTop
      for (const ticket of visible) {
        addNode(toGraphNode(ticket, { x: TASK_X, y }))
        layoutEdges.push({ source: project.id, target: ticket.id, kind: 'flow' })
        const usedH = placeWorkerGroup(ticket.ticketId ?? '', ticket.id, WORKER_X, y)
        y += Math.max(AGENT_GRAPH.nodeHeight, usedH) + (ROW_STEP - AGENT_GRAPH.nodeHeight)
      }
      const stackId = `stack:${project.id}`
      addNode({
        id: stackId,
        kind: 'stack',
        label: 'graphStackTasks',
        status: 'idle',
        sessionId: null,
        stackKey: project.id,
        stackTarget: 'task',
        stackCount: hiddenCount,
        x: TASK_X,
        y,
      })
      layoutEdges.push({ source: project.id, target: stackId, kind: 'flow' })
      blockHeight = y + AGENT_GRAPH.nodeHeight - blockTop
    }
    else if (projectTickets.length > 0) {
      let y = blockTop
      for (const ticket of projectTickets) {
        addNode(toGraphNode(ticket, { x: TASK_X, y }))
        layoutEdges.push({ source: project.id, target: ticket.id, kind: 'flow' })
        const usedH = placeWorkerGroup(ticket.ticketId ?? '', ticket.id, WORKER_X, y)
        y += Math.max(AGENT_GRAPH.nodeHeight, usedH) + (ROW_STEP - AGENT_GRAPH.nodeHeight)
      }
      blockHeight = y - (ROW_STEP - AGENT_GRAPH.nodeHeight) - blockTop
    }

    addNode(toGraphNode(project, {
      x: PROJECT_X,
      y: blockTop + (blockHeight - AGENT_GRAPH.nodeHeight) / 2,
    }))
    currentY = blockTop + blockHeight + PROJECT_GAP
  }

  for (const ticket of tickets) {
    if (placedIds.has(ticket.id))
      continue
    if (projects.some(p => p.projectId === ticket.projectId))
      continue
    addNode(toGraphNode(ticket, { x: TASK_X, y: currentY }))
    const usedH = placeWorkerGroup(ticket.ticketId ?? '', ticket.id, WORKER_X, currentY)
    currentY += Math.max(AGENT_GRAPH.nodeHeight, usedH) + (ROW_STEP - AGENT_GRAPH.nodeHeight)
  }

  for (const node of nodes) {
    if (placedIds.has(node.id) || node.kind === 'channel' || node.kind === 'orchestrator' || node.kind === 'ticket' || node.kind === 'worker')
      continue
    addNode(toGraphNode(node, { x: TASK_X, y: currentY }))
    currentY += ROW_STEP
  }

  const bodyNodes = placedNodes.filter(n => n.kind !== 'channel' && n.kind !== 'orchestrator')
  const minBodyY = bodyNodes.length ? Math.min(...bodyNodes.map(n => n.y), ...containers.map(c => c.y)) : 160
  const maxBodyY = bodyNodes.length ? Math.max(...bodyNodes.map(n => n.y + AGENT_GRAPH.nodeHeight), ...containers.map(c => c.y + c.height)) : 280
  const orchestratorY = Math.max(156, (minBodyY + maxBodyY - AGENT_GRAPH.nodeHeight) / 2)

  const channelNode = nodes.find(node => node.kind === 'channel')
  if (channelNode)
    addNode(toGraphNode(channelNode, { x: ROOT_X, y: orchestratorY - 116 }))

  const orchestratorNode = nodes.find(node => node.kind === 'orchestrator')
  if (orchestratorNode) {
    addNode(toGraphNode(orchestratorNode, { x: ROOT_X, y: orchestratorY }))
    for (const project of projects)
      layoutEdges.push({ source: orchestratorNode.id, target: project.id, kind: 'flow' })
  }

  for (const edge of edges) {
    if (edge.kind !== 'dependency' && edge.kind !== 'association')
      continue
    if (placedIds.has(edge.source) && placedIds.has(edge.target))
      layoutEdges.push({ source: edge.source, target: edge.target, kind: edge.kind })
  }

  return { nodes: placedNodes, edges: layoutEdges, containers }
}

export function graphBounds(nodes: readonly AgentGraphNode[], containers: readonly GraphContainer[] = []) {
  if (!nodes.length && !containers.length)
    return { width: AGENT_GRAPH.width, height: AGENT_GRAPH.height }
  const maxX = Math.max(
    0,
    ...nodes.map(node => node.x + AGENT_GRAPH.nodeWidth),
    ...containers.map(container => container.x + container.width),
  ) + 56
  const maxY = Math.max(
    0,
    ...nodes.map(node => node.y + AGENT_GRAPH.nodeHeight + (node.kind === 'stack' ? 12 : 0)),
    ...containers.map(container => container.y + container.height),
  ) + 56
  return {
    width: Math.max(AGENT_GRAPH.width, maxX),
    height: Math.max(AGENT_GRAPH.height, maxY),
  }
}

export function graphViewport(nodes: readonly AgentGraphNode[], view: GraphViewState, containers: readonly GraphContainer[] = []) {
  const bounds = graphBounds(nodes, containers)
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
