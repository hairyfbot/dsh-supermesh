import type { ReactNode } from 'react'
import type { GraphContainer } from '@/client/pages/overview/components/graph-layout'
import type { AgentGraphEdge, AgentGraphNode } from '@/client/types'
import { AGENT_GRAPH, AGENT_GRAPH_EDGE_COLORS } from '@/client/config/constants'
import { useTranslation } from '@/client/hooks/use-translation'

export function GraphEdgePath({
  edge,
  nodes,
  containers = [],
  selectedId,
}: {
  edge: AgentGraphEdge
  nodes: readonly AgentGraphNode[]
  containers?: readonly GraphContainer[]
  selectedId: string | null
}): ReactNode {
  const { t } = useTranslation()
  const source = nodes.find(node => node.id === edge.source)
  const targetNode = nodes.find(node => node.id === edge.target)
  const targetContainer = targetNode ? undefined : containers.find(container => container.id === edge.target)
  if (!source || (!targetNode && !targetContainer))
    return null

  const gap = 10
  const targetBox = targetNode
    ? { x: targetNode.x, y: targetNode.y, width: AGENT_GRAPH.nodeWidth, height: AGENT_GRAPH.nodeHeight }
    : { x: targetContainer!.x, y: targetContainer!.y, width: targetContainer!.width, height: targetContainer!.height }

  const vertical = Boolean(targetNode) && source.x === targetBox.x
  const down = targetBox.y >= source.y
  const sx = source.x + (vertical ? AGENT_GRAPH.nodeWidth / 2 : AGENT_GRAPH.nodeWidth + gap)
  const sy = source.y + (vertical ? down ? AGENT_GRAPH.nodeHeight + gap : -gap : AGENT_GRAPH.nodeHeight / 2)
  const tx = targetBox.x + (vertical ? targetBox.width / 2 : -gap)
  const ty = targetBox.y + (vertical ? down ? -gap : targetBox.height + gap : targetBox.height / 2)

  const related = !selectedId || edge.source === selectedId || edge.target === selectedId
  const tone = edge.kind === 'flow' && source.kind === 'route' ? 'dispatch' : edge.kind
  const color = AGENT_GRAPH_EDGE_COLORS[tone]
  const label = edge.kind === 'association' ? t('graphAssociation') : edge.kind === 'dependency' ? t('graphDependency') : null
  const isStackEdge = targetNode?.kind === 'stack'

  const dx = Math.max(40, Math.min(90, Math.abs(tx - sx) * 0.48))
  const path = vertical
    ? `M ${sx} ${sy} L ${tx} ${ty}`
    : `M ${sx} ${sy} C ${sx + dx} ${sy}, ${tx - dx} ${ty}, ${tx} ${ty}`
  const arrow = vertical
    ? `M ${tx - 3.5} ${ty + (down ? -6 : 6)} L ${tx} ${ty} L ${tx + 3.5} ${ty + (down ? -6 : 6)}`
    : `M ${tx - 6} ${ty - 3.5} L ${tx} ${ty} L ${tx - 6} ${ty + 3.5}`

  return (
    <g
      opacity={related ? (isStackEdge ? 0.72 : 1) : 0.22}
      pointerEvents="none"
      fill="none"
      stroke={color}
      strokeWidth={related && selectedId ? 1.8 : 1.35}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={path} strokeDasharray={edge.kind === 'association' || isStackEdge ? '5 4' : undefined} />
      {edge.kind !== 'association' && <path d={arrow} />}
      {label && <text x={edge.kind === 'dependency' ? sx - 10 : sx + 10} y={(sy + ty) / 2 + 4} fill={color} fontSize={12} textAnchor={edge.kind === 'dependency' ? 'end' : 'start'} paintOrder="stroke" stroke="var(--dsw-alias-bg-layer-1)" strokeWidth={6} strokeLinejoin="round">{label}</text>}
    </g>
  )
}
