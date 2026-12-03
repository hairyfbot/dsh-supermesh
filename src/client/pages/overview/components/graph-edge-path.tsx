import type { ReactNode } from 'react'
import type { AgentGraphEdge, AgentGraphNode } from '@/client/types'
import { AGENT_GRAPH, AGENT_GRAPH_EDGE_COLORS } from '@/client/config/constants'
import { useTranslation } from '@/client/hooks/use-translation'

function orthogonalBusPath(sx: number, sy: number, busX: number, corridorY: number, tx: number, ty: number): string {
  const dy = corridorY - sy
  const r = Math.min(6, Math.abs(dy) / 2, Math.abs(busX - sx) / 2, Math.abs(tx - busX) / 2, Math.abs(ty - corridorY) / 2)
  if (r < 2)
    return `M ${sx} ${sy} H ${busX} V ${corridorY} H ${tx} V ${ty}`
  const dir = dy >= 0 ? 1 : -1
  return `M ${sx} ${sy} H ${busX - r} Q ${busX} ${sy} ${busX} ${sy + dir * r} V ${corridorY - dir * r} Q ${busX} ${corridorY} ${busX + r} ${corridorY} H ${tx - r} Q ${tx} ${corridorY} ${tx} ${corridorY + r} V ${ty}`
}

export function GraphEdgePath({ edge, nodes, selectedId }: { edge: AgentGraphEdge, nodes: readonly AgentGraphNode[], selectedId: string | null }): ReactNode {
  const { t } = useTranslation()
  const source = nodes.find(node => node.id === edge.source)
  const target = nodes.find(node => node.id === edge.target)
  if (!source || !target)
    return null
  const gap = 6
  const related = !selectedId || edge.source === selectedId || edge.target === selectedId
  const tone = edge.kind === 'flow' && source.kind === 'route' ? 'dispatch' : edge.kind
  const color = AGENT_GRAPH_EDGE_COLORS[tone]
  const label = edge.kind === 'association' ? t('graphAssociation') : edge.kind === 'dependency' ? t('graphDependency') : null
  const routedToGrid = edge.kind === 'flow' && source.kind === 'route' && target.kind === 'task' && target.x - (source.x + AGENT_GRAPH.nodeWidth) > 120

  if (routedToGrid) {
    const sx = source.x + AGENT_GRAPH.nodeWidth + gap
    const sy = source.y + AGENT_GRAPH.nodeHeight / 2
    const busX = source.x + AGENT_GRAPH.nodeWidth + 46
    const corridorY = target.y - 14
    const tx = target.x + AGENT_GRAPH.nodeWidth / 2
    const ty = target.y - gap
    const path = orthogonalBusPath(sx, sy, busX, corridorY, tx, ty)
    const arrow = `M ${tx - 4} ${ty - 7} L ${tx} ${ty} L ${tx + 4} ${ty - 7}`
    return (
      <g opacity={related ? 1 : 0.2} pointerEvents="none" fill="none" stroke={color} strokeWidth={related && selectedId ? 1.8 : 1.3} strokeLinecap="round" strokeLinejoin="round">
        <path d={path} />
        <path d={arrow} />
      </g>
    )
  }

  const vertical = source.x === target.x
  const down = target.y >= source.y
  const sx = source.x + (vertical ? AGENT_GRAPH.nodeWidth / 2 : AGENT_GRAPH.nodeWidth + gap)
  const sy = source.y + (vertical ? down ? AGENT_GRAPH.nodeHeight + gap : -gap : AGENT_GRAPH.nodeHeight / 2)
  const tx = target.x + (vertical ? AGENT_GRAPH.nodeWidth / 2 : -gap)
  const ty = target.y + (vertical ? down ? -gap : AGENT_GRAPH.nodeHeight + gap : AGENT_GRAPH.nodeHeight / 2)
  const middle = (sx + tx) / 2
  const path = vertical
    ? `M ${sx} ${sy} L ${tx} ${ty}`
    : `M ${sx} ${sy} C ${middle} ${sy}, ${middle} ${ty}, ${tx - 16} ${ty} H ${tx}`
  const arrow = vertical
    ? `M ${tx - 4} ${ty + (down ? -7 : 7)} L ${tx} ${ty} L ${tx + 4} ${ty + (down ? -7 : 7)}`
    : `M ${tx - 7} ${ty - 4} L ${tx} ${ty} L ${tx - 7} ${ty + 4}`
  return (
    <g opacity={related ? 1 : 0.25} pointerEvents="none" fill="none" stroke={color} strokeWidth={related && selectedId ? 1.8 : 1.4} strokeLinecap="round" strokeLinejoin="round">
      <path d={path} strokeDasharray={edge.kind === 'association' ? '5 4' : undefined} />
      {edge.kind !== 'association' && <path d={arrow} />}
      {label && <text x={edge.kind === 'dependency' ? sx - 10 : sx + 10} y={(sy + ty) / 2 + 4} fill={color} fontSize={12} textAnchor={edge.kind === 'dependency' ? 'end' : 'start'} paintOrder="stroke" stroke="var(--dsw-alias-bg-layer-1)" strokeWidth={6} strokeLinejoin="round">{label}</text>}
    </g>
  )
}
