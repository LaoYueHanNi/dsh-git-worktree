import { describe, expect, it } from 'vitest'
import { computeGraphRect } from '../src/client/graph-layout.ts'

describe('computeGraphRect', () => {
  it('expands past a squeezed composer at 1361x960 when right sidebar and branch list are both open', () => {
    // 1361px viewport: left sidebar (~250px) + right sidebar (~460px) leaves ~600px composer.
    const rect = computeGraphRect({
      boundsLeft: 280,
      boundsWidth: 600,
      viewportWidth: 1361,
      viewportHeight: 960,
      lowerEdge: 860,
      chromeTop: 40,
      margin: 12,
      branchesHidden: false,
    })
    expect(rect.width).toBe(860)
    // Stays clamped within viewport margins and centered as closely as possible around composer.
    expect(rect.left).toBe(150)
    expect(rect.left + rect.width).toBeLessThanOrEqual(1361 - 12)
    expect(rect.height).toBe(700)
    expect(rect.bottom).toBe(100)
  })

  it('uses a smaller minimum width when the branch list is collapsed', () => {
    const rect = computeGraphRect({
      boundsLeft: 280,
      boundsWidth: 500,
      viewportWidth: 1361,
      viewportHeight: 960,
      lowerEdge: 860,
      chromeTop: 40,
      margin: 12,
      branchesHidden: true,
    })
    expect(rect.width).toBe(620)
    expect(rect.left).toBe(220)
  })

  it('preserves full composer width when the composer is already wider than the comfortable minimum', () => {
    const rect = computeGraphRect({
      boundsLeft: 180,
      boundsWidth: 960,
      viewportWidth: 1440,
      viewportHeight: 960,
      lowerEdge: 860,
      chromeTop: 40,
      margin: 12,
      branchesHidden: false,
    })
    expect(rect.width).toBe(960)
    expect(rect.left).toBe(180)
  })

  it('clamps width and left edge cleanly inside narrow viewports', () => {
    const rect = computeGraphRect({
      boundsLeft: 12,
      boundsWidth: 500,
      viewportWidth: 600,
      viewportHeight: 720,
      lowerEdge: 640,
      chromeTop: 32,
      margin: 12,
      branchesHidden: false,
    })
    expect(rect.width).toBe(576)
    expect(rect.left).toBe(12)
    expect(rect.height).toBe(596)
  })
})
