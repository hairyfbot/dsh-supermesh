import type { GetApiSupermeshNodeResponse } from '@/client/apis/index.type'
import { describe, expect, it } from 'vitest'
import { AGENT_GRAPH } from '@/client/config/constants'
import { graphBounds, layoutGraph, zoomViewportAt } from '@/client/pages/overview/components/graph-layout'

function overlaps(a: { x: number, y: number }, b: { x: number, y: number }): boolean {
  return a.x < b.x + AGENT_GRAPH.nodeWidth
    && a.x + AGENT_GRAPH.nodeWidth > b.x
    && a.y < b.y + AGENT_GRAPH.nodeHeight
    && a.y + AGENT_GRAPH.nodeHeight > b.y
}

describe('graph-layout', () => {
  it('stacks overflow tasks and sessions by default and expands into containers on demand', () => {
    const nodes: GetApiSupermeshNodeResponse = [
      { id: 'channel', kind: 'channel', label: 'GitHub', status: 'configured', projectId: null, ticketId: null, sessionId: null },
      { id: 'orchestrator', kind: 'orchestrator', label: 'main-1', status: 'running', projectId: null, ticketId: null, sessionId: 'main-1' },
      ...Array.from({ length: 4 }, (_, index) => ({
        id: `project:p${index}`,
        kind: 'project',
        label: `proj-${index}`,
        status: 'idle',
        projectId: `p${index}`,
        ticketId: null,
        sessionId: null,
      })),
      ...Array.from({ length: 42 }, (_, index) => ({
        id: `ticket:t${index}`,
        kind: 'ticket',
        label: `Task ${index}`,
        status: index === 0 ? 'running' : 'idle',
        projectId: `p${index % 4}`,
        ticketId: `t${index}`,
        sessionId: null,
      })),
      ...Array.from({ length: 5 }, (_, index) => ({
        id: `worker:w${index}`,
        kind: 'worker',
        label: `Worker ${index}`,
        status: index < 2 ? 'running' : 'queued',
        projectId: 'p0',
        ticketId: 't0',
        sessionId: index < 2 ? `w${index}` : null,
      })),
    ]

    const collapsed = layoutGraph({ nodes, edges: [], groups: [] })
    expect(collapsed.containers).toHaveLength(0)

    const taskStacks = collapsed.nodes.filter(node => node.kind === 'stack' && node.stackTarget === 'task')
    const sessionStacks = collapsed.nodes.filter(node => node.kind === 'stack' && node.stackTarget === 'session')
    expect(taskStacks).toHaveLength(4)
    expect(sessionStacks).toHaveLength(1)
    expect(sessionStacks[0]!.stackCount).toBe(3)

    for (let i = 0; i < collapsed.nodes.length; i++) {
      for (let j = i + 1; j < collapsed.nodes.length; j++)
        expect(overlaps(collapsed.nodes[i]!, collapsed.nodes[j]!)).toBe(false)
    }

    const bounds = graphBounds(collapsed.nodes, collapsed.containers)
    expect(bounds.height).toBeLessThan(1700)

    const expanded = layoutGraph({ nodes, edges: [], groups: [] }, new Set(['project:p0', 'ticket:t0']))
    expect(expanded.containers.some(c => c.stackKey === 'project:p0' && c.kind === 'task')).toBe(true)
    expect(expanded.containers.some(c => c.stackKey === 'ticket:t0' && c.kind === 'session')).toBe(true)
    expect(expanded.edges.filter(edge => edge.source === 'project:p0')).toEqual([
      { source: 'project:p0', target: 'container:project:p0', kind: 'flow' },
    ])
    expect(expanded.edges.filter(edge => edge.source === 'ticket:t0')).toEqual([
      { source: 'ticket:t0', target: 'container:ticket:t0', kind: 'flow' },
    ])
  })

  it('does not create stack nodes when tasks and sessions are within threshold', () => {
    const nodes: GetApiSupermeshNodeResponse = [
      { id: 'orchestrator', kind: 'orchestrator', label: 'main-1', status: 'idle', projectId: null, ticketId: null, sessionId: 'main-1' },
      { id: 'project:p0', kind: 'project', label: 'proj-0', status: 'idle', projectId: 'p0', ticketId: null, sessionId: null },
      ...Array.from({ length: 3 }, (_, index) => ({
        id: `ticket:t${index}`,
        kind: 'ticket',
        label: `Task ${index}`,
        status: 'idle',
        projectId: 'p0',
        ticketId: `t${index}`,
        sessionId: null,
      })),
      ...Array.from({ length: 3 }, (_, index) => ({
        id: `worker:w${index}`,
        kind: 'worker',
        label: `Worker ${index}`,
        status: 'running',
        projectId: 'p0',
        ticketId: 't0',
        sessionId: `w${index}`,
      })),
    ]

    const laid = layoutGraph({ nodes, edges: [], groups: [] })
    expect(laid.nodes.filter(node => node.kind === 'stack')).toHaveLength(0)
    expect(laid.containers).toHaveLength(0)
    expect(laid.nodes.filter(node => node.kind === 'task')).toHaveLength(3)
    expect(laid.nodes.filter(node => node.kind === 'session')).toHaveLength(3)
  })

  it('zoomViewportAt preserves world coordinates under the pointer and clamps zoom', () => {
    const bounds = { width: 1400, height: 900 }
    const rect = { width: 1000, height: 500 }
    const pointer = { x: 720, y: 180 }
    const initial = { zoom: 1, x: 0, y: 0 }

    const toWorld = (view: { zoom: number, x: number, y: number }) => {
      const w = bounds.width / view.zoom
      const h = bounds.height / view.zoom
      const left = (bounds.width - w) / 2 + view.x
      const top = (bounds.height - h) / 2 + view.y
      const scale = Math.min(rect.width / w, rect.height / h)
      const offsetX = (rect.width - w * scale) / 2
      const offsetY = (rect.height - h * scale) / 2
      return {
        x: left + (pointer.x - offsetX) / scale,
        y: top + (pointer.y - offsetY) / scale,
      }
    }

    const before = toWorld(initial)
    const zoomed = zoomViewportAt(bounds, initial, 2.2, pointer, rect)
    const after = toWorld(zoomed)

    expect(zoomed.zoom).toBeCloseTo(2.2, 6)
    expect(after.x).toBeCloseTo(before.x, 4)
    expect(after.y).toBeCloseTo(before.y, 4)

    const clampedMax = zoomViewportAt(bounds, initial, 99, pointer, rect)
    expect(clampedMax.zoom).toBe(AGENT_GRAPH.zoomMax)
    const clampedMin = zoomViewportAt(bounds, initial, 0.01, pointer, rect)
    expect(clampedMin.zoom).toBe(AGENT_GRAPH.zoomMin)
  })
})
