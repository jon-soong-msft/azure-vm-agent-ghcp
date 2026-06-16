import { useEffect, useRef, useState } from 'react'
import { Chat, ChatMessage, ChatMyMessage } from '@fluentui-contrib/react-chat'
import {
  Badge,
  Caption1,
  makeStyles,
  mergeClasses,
  Spinner,
  tokens
} from '@fluentui/react-components'
import {
  CheckmarkCircleFilled,
  ChevronDownRegular,
  ChevronRightRegular,
  ErrorCircleFilled,
  LightbulbFilled,
  WrenchRegular
} from '@fluentui/react-icons'
import type { ChatItem, ChatReasoningItem, ChatToolItem } from '../useChat'
import { Markdown } from './Markdown'

const useStyles = makeStyles({
  scroll: {
    flex: 1,
    overflowY: 'auto',
    padding: tokens.spacingHorizontalL
  },
  empty: {
    height: '100%',
    display: 'flex',
    flexDirection: 'column',
    gap: tokens.spacingVerticalS,
    alignItems: 'center',
    justifyContent: 'center',
    color: tokens.colorNeutralForeground3,
    textAlign: 'center'
  },
  bubbleText: { whiteSpace: 'pre-wrap', wordBreak: 'break-word' },

  // Collapsible block shared by reasoning + tool traces.
  block: {
    margin: `${tokens.spacingVerticalXS} 0`,
    border: `1px solid ${tokens.colorNeutralStroke2}`,
    borderRadius: tokens.borderRadiusMedium,
    backgroundColor: tokens.colorNeutralBackground2,
    maxWidth: '92%',
    overflow: 'hidden'
  },
  blockHeader: {
    display: 'flex',
    alignItems: 'center',
    gap: tokens.spacingHorizontalS,
    width: '100%',
    border: 'none',
    background: 'none',
    textAlign: 'left',
    padding: `${tokens.spacingVerticalXS} ${tokens.spacingHorizontalS}`,
    color: tokens.colorNeutralForeground2,
    fontSize: tokens.fontSizeBase200,
    fontFamily: tokens.fontFamilyBase,
    ':hover': { backgroundColor: tokens.colorNeutralBackground2Hover }
  },
  headerLabel: { fontWeight: tokens.fontWeightSemibold },
  headerName: {
    fontFamily: tokens.fontFamilyMonospace,
    wordBreak: 'break-all',
    flex: 1,
    minWidth: 0
  },
  chevron: { flexShrink: 0, color: tokens.colorNeutralForeground3 },
  spacer: { flex: 1 },

  blockBody: {
    padding: `${tokens.spacingVerticalS} ${tokens.spacingHorizontalM}`,
    borderTop: `1px solid ${tokens.colorNeutralStroke2}`
  },
  reasoningBody: {
    color: tokens.colorNeutralForeground2,
    fontSize: tokens.fontSizeBase200
  },
  sectionLabel: {
    display: 'block',
    margin: `${tokens.spacingVerticalS} 0 ${tokens.spacingVerticalXXS}`,
    color: tokens.colorNeutralForeground3,
    fontSize: tokens.fontSizeBase100,
    textTransform: 'uppercase',
    letterSpacing: '0.04em'
  },
  pre: {
    margin: 0,
    padding: tokens.spacingHorizontalS,
    backgroundColor: tokens.colorNeutralBackground4,
    borderRadius: tokens.borderRadiusSmall,
    fontFamily: tokens.fontFamilyMonospace,
    fontSize: tokens.fontSizeBase200,
    whiteSpace: 'pre-wrap',
    wordBreak: 'break-word',
    maxHeight: '320px',
    overflowY: 'auto'
  },
  errorPre: {
    backgroundColor: tokens.colorPaletteRedBackground1,
    color: tokens.colorPaletteRedForeground1
  },

  typing: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: tokens.spacingHorizontalS,
    margin: `${tokens.spacingVerticalXS} 0`,
    padding: `${tokens.spacingVerticalXS} ${tokens.spacingHorizontalM}`,
    borderRadius: tokens.borderRadiusLarge,
    backgroundColor: tokens.colorNeutralBackground3,
    color: tokens.colorNeutralForeground3,
    fontSize: tokens.fontSizeBase200,
    width: 'fit-content'
  },
  dots: { display: 'inline-flex', gap: '4px', alignItems: 'center' },
  dot: {
    width: '6px',
    height: '6px',
    borderRadius: tokens.borderRadiusCircular,
    backgroundColor: tokens.colorNeutralForeground3,
    animationName: {
      '0%, 80%, 100%': { opacity: 0.2, transform: 'translateY(0)' },
      '40%': { opacity: 1, transform: 'translateY(-3px)' }
    },
    animationDuration: '1.2s',
    animationIterationCount: 'infinite',
    animationTimingFunction: 'ease-in-out'
  }
})

const SUGGESTIONS = [
  'What is an Azure resource group, per the guide?',
  'List my Azure VMs and their power state.',
  'VM web-01 in rg-prod feels slow — what is using the most memory?'
]

function TypingIndicator({ label }: { label: string }): JSX.Element {
  const styles = useStyles()
  return (
    <div className={styles.typing}>
      <span>{label}</span>
      <span className={styles.dots}>
        <span className={styles.dot} style={{ animationDelay: '0ms' }} />
        <span className={styles.dot} style={{ animationDelay: '160ms' }} />
        <span className={styles.dot} style={{ animationDelay: '320ms' }} />
      </span>
    </div>
  )
}

function ReasoningRow({ item }: { item: ChatReasoningItem }): JSX.Element {
  const styles = useStyles()
  const [open, setOpen] = useState<boolean>(!!item.streaming)

  return (
    <div className={styles.block}>
      <button className={styles.blockHeader} onClick={() => setOpen((o) => !o)}>
        <LightbulbFilled primaryFill={tokens.colorPaletteYellowForeground1} />
        <span className={styles.headerLabel}>Reasoning</span>
        {item.streaming && <Spinner size="extra-tiny" />}
        <span className={styles.spacer} />
        {open ? (
          <ChevronDownRegular className={styles.chevron} />
        ) : (
          <ChevronRightRegular className={styles.chevron} />
        )}
      </button>
      {open && (
        <div className={mergeClasses(styles.blockBody, styles.reasoningBody)}>
          <Markdown content={item.streaming ? `${item.text} ▍` : item.text} />
        </div>
      )}
    </div>
  )
}

function ToolRow({ item }: { item: ChatToolItem }): JSX.Element {
  const styles = useStyles()
  const [open, setOpen] = useState(false)
  const hasTrace = !!(item.args || item.output || item.error || item.progress)

  return (
    <div className={styles.block}>
      <button
        className={styles.blockHeader}
        onClick={() => hasTrace && setOpen((o) => !o)}
        style={{ cursor: hasTrace ? 'pointer' : 'default' }}
      >
        {item.status === 'running' ? (
          <Spinner size="extra-tiny" />
        ) : item.status === 'done' ? (
          <CheckmarkCircleFilled primaryFill={tokens.colorPaletteGreenForeground1} />
        ) : (
          <ErrorCircleFilled primaryFill={tokens.colorPaletteRedForeground1} />
        )}
        <WrenchRegular />
        <span className={styles.headerName}>
          {item.tool}
          {item.detail ? `: ${item.detail}` : ''}
        </span>
        {hasTrace &&
          (open ? (
            <ChevronDownRegular className={styles.chevron} />
          ) : (
            <ChevronRightRegular className={styles.chevron} />
          ))}
      </button>
      {open && hasTrace && (
        <div className={styles.blockBody}>
          {item.args && (
            <>
              <span className={styles.sectionLabel}>Input</span>
              <pre className={styles.pre}>{item.args}</pre>
            </>
          )}
          {item.progress && (
            <>
              <span className={styles.sectionLabel}>Progress</span>
              <pre className={styles.pre}>{item.progress}</pre>
            </>
          )}
          {item.output && (
            <>
              <span className={styles.sectionLabel}>Output</span>
              <pre className={styles.pre}>{item.output}</pre>
            </>
          )}
          {item.error && (
            <>
              <span className={styles.sectionLabel}>Error</span>
              <pre className={mergeClasses(styles.pre, styles.errorPre)}>{item.error}</pre>
            </>
          )}
        </div>
      )}
    </div>
  )
}

interface Props {
  items: ChatItem[]
  busy: boolean
  thinking: boolean
}

export function MessageList({ items, busy, thinking }: Props): JSX.Element {
  const styles = useStyles()
  const bottomRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' })
  }, [items, busy, thinking])

  if (items.length === 0 && !busy) {
    return (
      <div className={styles.scroll}>
        <div className={styles.empty}>
          <Badge appearance="tint" size="extra-large">
            Azure VM Ops
          </Badge>
          <Caption1>Ask an Azure question, or triage and remediate a VM. Try:</Caption1>
          {SUGGESTIONS.map((s) => (
            <Caption1 key={s} style={{ color: tokens.colorNeutralForeground2 }}>
              “{s}”
            </Caption1>
          ))}
        </div>
      </div>
    )
  }

  // Label the indicator based on whether a tool is currently executing.
  const toolRunning = items.some((it) => it.kind === 'tool' && it.status === 'running')
  const thinkingLabel = toolRunning ? 'Working' : 'Thinking'

  return (
    <div className={styles.scroll}>
      <Chat>
        {items.map((item) => {
          if (item.kind === 'reasoning') return <ReasoningRow key={item.id} item={item} />
          if (item.kind === 'tool') return <ToolRow key={item.id} item={item} />
          if (item.kind === 'user')
            return (
              <ChatMyMessage key={item.id}>
                <span className={styles.bubbleText}>{item.text}</span>
              </ChatMyMessage>
            )
          return (
            <ChatMessage key={item.id}>
              <Markdown content={item.streaming ? `${item.text} ▍` : item.text} />
            </ChatMessage>
          )
        })}
        {thinking && <TypingIndicator label={thinkingLabel} />}
      </Chat>
      <div ref={bottomRef} />
    </div>
  )
}
