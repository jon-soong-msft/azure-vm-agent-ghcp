import { memo, useMemo } from 'react'
import { Caption1, Text, makeStyles, tokens } from '@fluentui/react-components'

/**
 * Structured chart payload the agent emits inside a ```vmchart fenced block.
 * Rendered as a rich "adaptive" card instead of ASCII art.
 */
export interface ChartPoint {
  x: string | number
  y: number
}
export interface ChartSeries {
  name?: string
  points: ChartPoint[]
}
export interface ChartFact {
  label: string
  value: string
}
export interface ChartSpec {
  type?: 'line' | 'area' | 'bar'
  title?: string
  xLabel?: string
  yLabel?: string
  unit?: string
  series: ChartSeries[]
  facts?: ChartFact[]
  summary?: string
}

const useStyles = makeStyles({
  card: {
    margin: `${tokens.spacingVerticalS} 0`,
    border: `1px solid ${tokens.colorNeutralStroke2}`,
    borderRadius: tokens.borderRadiusXLarge,
    backgroundColor: tokens.colorNeutralBackground2,
    overflow: 'hidden',
    maxWidth: '100%'
  },
  header: {
    padding: `${tokens.spacingVerticalM} ${tokens.spacingHorizontalL} 0`
  },
  title: { display: 'block', fontWeight: tokens.fontWeightSemibold },
  facts: {
    display: 'flex',
    flexWrap: 'wrap',
    gap: `${tokens.spacingVerticalXS} ${tokens.spacingHorizontalL}`,
    padding: `${tokens.spacingVerticalS} ${tokens.spacingHorizontalL} 0`
  },
  fact: { display: 'flex', flexDirection: 'column', minWidth: '90px' },
  factLabel: {
    color: tokens.colorNeutralForeground3,
    fontSize: tokens.fontSizeBase100,
    textTransform: 'uppercase',
    letterSpacing: '0.04em'
  },
  factValue: { fontSize: tokens.fontSizeBase200, fontWeight: tokens.fontWeightSemibold },
  chartWrap: { padding: `${tokens.spacingVerticalM} ${tokens.spacingHorizontalL}` },
  svg: { display: 'block', width: '100%', height: 'auto', overflow: 'visible' },
  summary: {
    padding: `0 ${tokens.spacingHorizontalL} ${tokens.spacingVerticalM}`,
    color: tokens.colorNeutralForeground2
  },
  legend: {
    display: 'flex',
    flexWrap: 'wrap',
    gap: tokens.spacingHorizontalM,
    padding: `0 ${tokens.spacingHorizontalL} ${tokens.spacingVerticalS}`
  },
  legendItem: { display: 'flex', alignItems: 'center', gap: tokens.spacingHorizontalXS },
  legendSwatch: { width: '10px', height: '10px', borderRadius: tokens.borderRadiusSmall },
  legendLabel: { color: tokens.colorNeutralForeground2, fontSize: tokens.fontSizeBase200 }
})

const SERIES_COLORS = [
  tokens.colorBrandForeground1,
  tokens.colorPaletteGreenForeground1,
  tokens.colorPalettePurpleForeground2,
  tokens.colorPaletteBerryForeground1
]

const VIEW_W = 640
const VIEW_H = 240
const PAD = { top: 12, right: 16, bottom: 28, left: 40 }

function niceTicks(min: number, max: number, count = 4): number[] {
  if (min === max) {
    const pad = Math.abs(min) > 0 ? Math.abs(min) * 0.5 : 1
    min -= pad
    max += pad
  }
  const span = max - min
  const step = Math.pow(10, Math.floor(Math.log10(span / count)))
  const err = (span / count) / step
  const mult = err >= 7.5 ? 10 : err >= 3 ? 5 : err >= 1.5 ? 2 : 1
  const niceStep = mult * step
  const niceMin = Math.floor(min / niceStep) * niceStep
  const niceMax = Math.ceil(max / niceStep) * niceStep
  const ticks: number[] = []
  for (let v = niceMin; v <= niceMax + niceStep / 2; v += niceStep) ticks.push(Number(v.toFixed(6)))
  return ticks
}

function fmt(n: number): string {
  if (Math.abs(n) >= 1000) return `${(n / 1000).toFixed(1)}k`
  if (Number.isInteger(n)) return String(n)
  return n.toFixed(Math.abs(n) < 1 ? 2 : 1)
}

export const ChartCard = memo(function ChartCard({ spec }: { spec: ChartSpec }): JSX.Element {
  const styles = useStyles()

  const model = useMemo(() => {
    const series = (spec.series ?? []).filter((s) => s.points?.length)
    const allY = series.flatMap((s) => s.points.map((p) => p.y)).filter((y) => Number.isFinite(y))
    const yMinRaw = Math.min(...allY, 0)
    const yMaxRaw = Math.max(...allY, 1)
    const ticks = niceTicks(yMinRaw, yMaxRaw)
    const yMin = ticks[0]
    const yMax = ticks[ticks.length - 1]
    const maxLen = Math.max(1, ...series.map((s) => s.points.length))
    const labels = (series[0]?.points ?? []).map((p) => String(p.x))

    const plotW = VIEW_W - PAD.left - PAD.right
    const plotH = VIEW_H - PAD.top - PAD.bottom
    const xAt = (i: number): number =>
      PAD.left + (maxLen === 1 ? plotW / 2 : (i / (maxLen - 1)) * plotW)
    const yAt = (v: number): number =>
      PAD.top + plotH - ((v - yMin) / (yMax - yMin || 1)) * plotH

    return { series, ticks, yMin, yMax, maxLen, labels, plotW, plotH, xAt, yAt }
  }, [spec])

  const isBar = spec.type === 'bar'
  const isArea = spec.type === 'area'
  const { series, ticks, maxLen, labels, plotH, xAt, yAt } = model

  // Sample x labels so they don't overlap.
  const labelStep = Math.ceil(maxLen / 8)

  return (
    <div className={styles.card}>
      {spec.title && (
        <div className={styles.header}>
          <Text className={styles.title}>{spec.title}</Text>
        </div>
      )}

      {spec.facts && spec.facts.length > 0 && (
        <div className={styles.facts}>
          {spec.facts.map((f) => (
            <div key={f.label} className={styles.fact}>
              <span className={styles.factLabel}>{f.label}</span>
              <span className={styles.factValue}>{f.value}</span>
            </div>
          ))}
        </div>
      )}

      {series.length > 1 && (
        <div className={styles.legend}>
          {series.map((s, i) => (
            <span key={s.name ?? i} className={styles.legendItem}>
              <span
                className={styles.legendSwatch}
                style={{ backgroundColor: SERIES_COLORS[i % SERIES_COLORS.length] }}
              />
              <span className={styles.legendLabel}>{s.name ?? `Series ${i + 1}`}</span>
            </span>
          ))}
        </div>
      )}

      <div className={styles.chartWrap}>
        <svg
          className={styles.svg}
          viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}
          role="img"
          aria-label={spec.title ?? 'chart'}
          preserveAspectRatio="xMidYMid meet"
        >
          {/* Y gridlines + ticks */}
          {ticks.map((t) => {
            const y = yAt(t)
            return (
              <g key={`t-${t}`}>
                <line
                  x1={PAD.left}
                  y1={y}
                  x2={VIEW_W - PAD.right}
                  y2={y}
                  stroke={tokens.colorNeutralStroke2}
                  strokeWidth={1}
                />
                <text
                  x={PAD.left - 6}
                  y={y + 3}
                  textAnchor="end"
                  fontSize={10}
                  fill={tokens.colorNeutralForeground3}
                >
                  {fmt(t)}
                  {spec.unit ?? ''}
                </text>
              </g>
            )
          })}

          {/* X axis labels */}
          {labels.map((lbl, i) =>
            i % labelStep === 0 ? (
              <text
                key={`x-${i}`}
                x={xAt(i)}
                y={VIEW_H - PAD.bottom + 16}
                textAnchor="middle"
                fontSize={10}
                fill={tokens.colorNeutralForeground3}
              >
                {lbl}
              </text>
            ) : null
          )}

          {/* Series */}
          {series.map((s, si) => {
            const color = SERIES_COLORS[si % SERIES_COLORS.length]
            if (isBar) {
              const groupW = (model.plotW / Math.max(1, maxLen)) * 0.7
              const barW = groupW / series.length
              return (
                <g key={`bar-${si}`}>
                  {s.points.map((p, i) => {
                    const cx = xAt(i) - groupW / 2 + si * barW
                    const y = yAt(p.y)
                    const baseY = yAt(model.yMin)
                    return (
                      <rect
                        key={i}
                        x={cx}
                        y={Math.min(y, baseY)}
                        width={Math.max(1, barW - 1)}
                        height={Math.abs(baseY - y)}
                        fill={color}
                        rx={1}
                      />
                    )
                  })}
                </g>
              )
            }

            const line = s.points
              .map((p, i) => `${i === 0 ? 'M' : 'L'} ${xAt(i).toFixed(1)} ${yAt(p.y).toFixed(1)}`)
              .join(' ')
            const baseY = PAD.top + plotH
            const areaPath =
              s.points.length > 0
                ? `${line} L ${xAt(s.points.length - 1).toFixed(1)} ${baseY} L ${xAt(0).toFixed(
                    1
                  )} ${baseY} Z`
                : ''
            return (
              <g key={`line-${si}`}>
                {isArea && areaPath && <path d={areaPath} fill={color} fillOpacity={0.15} />}
                <path d={line} fill="none" stroke={color} strokeWidth={2} strokeLinejoin="round" />
                {s.points.map((p, i) => (
                  <circle key={i} cx={xAt(i)} cy={yAt(p.y)} r={2.5} fill={color} />
                ))}
              </g>
            )
          })}
        </svg>
      </div>

      {spec.summary && (
        <Caption1 as="p" className={styles.summary}>
          {spec.summary}
        </Caption1>
      )}
    </div>
  )
})

/** Parse + validate a ```vmchart payload. Returns null when it is not a usable chart. */
export function parseChartSpec(raw: string): ChartSpec | null {
  let data: unknown
  try {
    data = JSON.parse(raw)
  } catch {
    return null
  }
  if (!data || typeof data !== 'object') return null
  const obj = data as Record<string, unknown>
  const series = Array.isArray(obj.series) ? (obj.series as ChartSeries[]) : []
  const usable = series.some((s) => Array.isArray(s?.points) && s.points.length > 0)
  if (!usable) return null
  return obj as unknown as ChartSpec
}
