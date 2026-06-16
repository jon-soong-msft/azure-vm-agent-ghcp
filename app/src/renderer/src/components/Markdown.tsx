import { memo, type ReactNode } from 'react'
import ReactMarkdown, { type Components } from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { makeStyles, mergeClasses, tokens } from '@fluentui/react-components'
import { ChartCard, parseChartSpec } from './ChartCard'

const useStyles = makeStyles({
  root: {
    // Collapse default margins on the outer-most block elements so bubbles stay tight.
    '& > :first-child': { marginTop: 0 },
    '& > :last-child': { marginBottom: 0 },
    lineHeight: tokens.lineHeightBase300,
    wordBreak: 'break-word'
  },
  p: { margin: `0 0 ${tokens.spacingVerticalS}` },
  heading: {
    margin: `${tokens.spacingVerticalM} 0 ${tokens.spacingVerticalXS}`,
    fontWeight: tokens.fontWeightSemibold,
    lineHeight: tokens.lineHeightBase400
  },
  list: {
    margin: `0 0 ${tokens.spacingVerticalS}`,
    paddingLeft: tokens.spacingHorizontalXL
  },
  li: { margin: `${tokens.spacingVerticalXXS} 0` },
  inlineCode: {
    fontFamily: tokens.fontFamilyMonospace,
    fontSize: '0.9em',
    backgroundColor: tokens.colorNeutralBackground4,
    padding: `1px ${tokens.spacingHorizontalXS}`,
    borderRadius: tokens.borderRadiusSmall
  },
  pre: {
    margin: `0 0 ${tokens.spacingVerticalS}`,
    padding: tokens.spacingHorizontalM,
    backgroundColor: tokens.colorNeutralBackground4,
    borderRadius: tokens.borderRadiusMedium,
    overflowX: 'auto'
  },
  preCode: {
    fontFamily: tokens.fontFamilyMonospace,
    fontSize: tokens.fontSizeBase200,
    whiteSpace: 'pre',
    backgroundColor: 'transparent',
    padding: 0
  },
  link: { color: tokens.colorBrandForegroundLink, textDecoration: 'none' },
  blockquote: {
    margin: `0 0 ${tokens.spacingVerticalS}`,
    paddingLeft: tokens.spacingHorizontalM,
    borderLeft: `3px solid ${tokens.colorNeutralStroke1}`,
    color: tokens.colorNeutralForeground2
  },
  table: {
    borderCollapse: 'collapse',
    margin: `0 0 ${tokens.spacingVerticalS}`,
    fontSize: tokens.fontSizeBase200
  },
  th: {
    border: `1px solid ${tokens.colorNeutralStroke2}`,
    padding: `${tokens.spacingVerticalXXS} ${tokens.spacingHorizontalS}`,
    backgroundColor: tokens.colorNeutralBackground3,
    textAlign: 'left'
  },
  td: {
    border: `1px solid ${tokens.colorNeutralStroke2}`,
    padding: `${tokens.spacingVerticalXXS} ${tokens.spacingHorizontalS}`
  },
  hr: {
    border: 'none',
    borderTop: `1px solid ${tokens.colorNeutralStroke2}`,
    margin: `${tokens.spacingVerticalM} 0`
  }
})

function openExternal(href?: string): void {
  if (href && /^https?:\/\//i.test(href)) {
    void window.api.openExternal(href)
  }
}

/** Extract the className + raw text of a `<pre>`'s inner `<code>` child. */
function getCodeChild(children: ReactNode): { className?: string; content: string } | null {
  const child = Array.isArray(children) ? children[0] : children
  if (!child || typeof child !== 'object') return null
  const props = (child as { props?: { className?: string; children?: ReactNode } }).props
  if (!props) return null
  const content = Array.isArray(props.children)
    ? props.children.join('')
    : String(props.children ?? '')
  return { className: props.className, content }
}

interface MarkdownProps {
  content: string
  className?: string
}

/**
 * Renders assistant text as Markdown using Fluent UI tokens for styling.
 * Raw HTML is intentionally not enabled (no rehype-raw), so user/agent content
 * cannot inject markup — this keeps rendering XSS-safe. Links open in the
 * system browser via the main process rather than navigating the renderer.
 */
export const Markdown = memo(function Markdown({ content, className }: MarkdownProps): JSX.Element {
  const styles = useStyles()

  const components: Components = {
    p: ({ children }) => <p className={styles.p}>{children as ReactNode}</p>,
    h1: ({ children }) => <h3 className={styles.heading}>{children as ReactNode}</h3>,
    h2: ({ children }) => <h3 className={styles.heading}>{children as ReactNode}</h3>,
    h3: ({ children }) => <h3 className={styles.heading}>{children as ReactNode}</h3>,
    h4: ({ children }) => <h4 className={styles.heading}>{children as ReactNode}</h4>,
    ul: ({ children }) => <ul className={styles.list}>{children as ReactNode}</ul>,
    ol: ({ children }) => <ol className={styles.list}>{children as ReactNode}</ol>,
    li: ({ children }) => <li className={styles.li}>{children as ReactNode}</li>,
    a: ({ href, children }) => (
      <a
        className={styles.link}
        href={href}
        onClick={(e) => {
          e.preventDefault()
          openExternal(href)
        }}
      >
        {children as ReactNode}
      </a>
    ),
    blockquote: ({ children }) => (
      <blockquote className={styles.blockquote}>{children as ReactNode}</blockquote>
    ),
    code: ({ className: cn, children, ...props }) => {
      // Block code carries a language-* class (from ```lang fences); inline code does not.
      const isBlock = typeof cn === 'string' && cn.includes('language-')
      return isBlock ? (
        <code className={mergeClasses(styles.preCode, cn)} {...props}>
          {children as ReactNode}
        </code>
      ) : (
        <code className={styles.inlineCode} {...props}>
          {children as ReactNode}
        </code>
      )
    },
    pre: ({ children }) => {
      // Render a structured ```vmchart block as a rich chart card; otherwise a
      // normal code block. Falls back to raw text if the payload doesn't parse.
      const code = getCodeChild(children)
      if (code && typeof code.className === 'string' && code.className.includes('language-vmchart')) {
        const spec = parseChartSpec(code.content.trim())
        if (spec) return <ChartCard spec={spec} />
      }
      return <pre className={styles.pre}>{children as ReactNode}</pre>
    },
    table: ({ children }) => <table className={styles.table}>{children as ReactNode}</table>,
    th: ({ children }) => <th className={styles.th}>{children as ReactNode}</th>,
    td: ({ children }) => <td className={styles.td}>{children as ReactNode}</td>,
    hr: () => <hr className={styles.hr} />
  }

  return (
    <div className={mergeClasses(styles.root, className)}>
      <ReactMarkdown remarkPlugins={[remarkGfm]} components={components}>
        {content}
      </ReactMarkdown>
    </div>
  )
})
