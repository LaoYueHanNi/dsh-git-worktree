/**
 * Pure placement math for the expanded commit-graph popup.
 *
 * When a right sidebar squeezes `[data-composer-card]` (e.g. a 1361×960 window
 * with both the right sidebar and the graph's branch tree open), clamping the
 * portaled popup strictly to `bounds.width` crushes the commit graph down to a
 * few dozen pixels. Expanding up to a comfortable target width within the
 * available viewport keeps column headers single-line and commit titles legible
 * while staying centered over the composer whenever space permits.
 */

export interface GraphRectInput {
  readonly boundsLeft: number
  readonly boundsWidth: number
  readonly viewportWidth: number
  readonly viewportHeight: number
  readonly lowerEdge: number
  readonly chromeTop: number
  readonly margin: number
  readonly branchesHidden: boolean
}

export interface GraphRect {
  readonly left: number
  readonly width: number
  readonly height: number
  readonly bottom: number
}

const MAX_GRAPH_WIDTH = 1060
const MAX_GRAPH_HEIGHT = 700
/** Target width when the left branch list (236px) + toolbar (36px) are shown beside the graph. */
const COMFORTABLE_WITH_BRANCHES = 860
/** Target width when the left branch list is collapsed. */
const COMFORTABLE_WITHOUT_BRANCHES = 620

export function computeGraphRect(input: GraphRectInput): GraphRect {
  const {
    boundsLeft,
    boundsWidth,
    viewportWidth,
    viewportHeight,
    lowerEdge,
    chromeTop,
    margin,
    branchesHidden,
  } = input
  const maxAvailable = Math.max(0, viewportWidth - 2 * margin)
  const targetMin = branchesHidden ? COMFORTABLE_WITHOUT_BRANCHES : COMFORTABLE_WITH_BRANCHES
  const desired = Math.max(boundsWidth, targetMin)
  const width = Math.max(0, Math.min(MAX_GRAPH_WIDTH, desired, maxAvailable))
  const ceiling = chromeTop + margin
  const height = Math.max(0, Math.min(MAX_GRAPH_HEIGHT, lowerEdge - ceiling))
  const centeredLeft = boundsLeft + (boundsWidth - width) / 2
  const left = Math.min(Math.max(centeredLeft, margin), Math.max(margin, viewportWidth - width - margin))
  return { left, width, height, bottom: viewportHeight - lowerEdge }
}
