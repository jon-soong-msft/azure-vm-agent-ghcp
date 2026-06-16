import { Button, Spinner, Text, makeStyles, mergeClasses, tokens } from '@fluentui/react-components'
import { AddRegular, ChatRegular, DeleteRegular } from '@fluentui/react-icons'
import type { SessionListItem } from '../useChat'

const useStyles = makeStyles({
  root: {
    width: '248px',
    flexShrink: 0,
    display: 'flex',
    flexDirection: 'column',
    minHeight: 0,
    borderRight: `1px solid ${tokens.colorNeutralStroke2}`,
    backgroundColor: tokens.colorNeutralBackground2
  },
  header: {
    display: 'flex',
    alignItems: 'center',
    gap: tokens.spacingHorizontalS,
    padding: `${tokens.spacingVerticalS} ${tokens.spacingHorizontalM}`
  },
  title: {
    flex: 1,
    fontWeight: tokens.fontWeightSemibold,
    color: tokens.colorNeutralForeground2
  },
  list: {
    flex: 1,
    overflowY: 'auto',
    padding: `0 ${tokens.spacingHorizontalS} ${tokens.spacingVerticalS}`,
    display: 'flex',
    flexDirection: 'column',
    gap: tokens.spacingVerticalXXS
  },
  row: {
    display: 'flex',
    alignItems: 'center',
    gap: tokens.spacingHorizontalXS,
    padding: `${tokens.spacingVerticalXS} ${tokens.spacingHorizontalS}`,
    borderRadius: tokens.borderRadiusMedium,
    cursor: 'pointer',
    color: tokens.colorNeutralForeground2,
    ':hover': { backgroundColor: tokens.colorNeutralBackground2Hover },
    // Reveal the delete button on row hover.
    ':hover .session-delete': { visibility: 'visible' }
  },
  rowActive: {
    backgroundColor: tokens.colorNeutralBackground1Selected,
    ':hover': { backgroundColor: tokens.colorNeutralBackground1Selected }
  },
  rowIcon: { flexShrink: 0, color: tokens.colorNeutralForeground3 },
  rowTitle: {
    flex: 1,
    minWidth: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontSize: tokens.fontSizeBase200
  },
  delete: {
    visibility: 'hidden',
    flexShrink: 0
  },
  empty: {
    padding: tokens.spacingHorizontalM,
    color: tokens.colorNeutralForeground3,
    fontSize: tokens.fontSizeBase200
  }
})

interface Props {
  sessions: SessionListItem[]
  activeId: string | null
  disabled: boolean
  onSelect: (id: string) => void
  onNew: () => void
  onDelete: (id: string) => void
}

export function SessionSidebar({
  sessions,
  activeId,
  disabled,
  onSelect,
  onNew,
  onDelete
}: Props): JSX.Element {
  const styles = useStyles()

  return (
    <div className={styles.root}>
      <div className={styles.header}>
        <Text className={styles.title}>Chats</Text>
        <Button
          size="small"
          appearance="primary"
          icon={<AddRegular />}
          disabled={disabled}
          onClick={onNew}
        >
          New
        </Button>
      </div>

      <div className={styles.list}>
        {sessions.length === 0 && <span className={styles.empty}>No chats yet.</span>}
        {sessions.map((s) => (
          <div
            key={s.id}
            className={mergeClasses(styles.row, s.id === activeId && styles.rowActive)}
            onClick={() => onSelect(s.id)}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault()
                onSelect(s.id)
              }
            }}
          >
            {s.busy ? (
              <Spinner size="extra-tiny" />
            ) : (
              <ChatRegular className={styles.rowIcon} />
            )}
            <span className={styles.rowTitle} title={s.title}>
              {s.title || 'New chat'}
            </span>
            <Button
              className={mergeClasses(styles.delete, 'session-delete')}
              size="small"
              appearance="subtle"
              icon={<DeleteRegular />}
              aria-label="Delete chat"
              title="Delete chat"
              onClick={(e) => {
                e.stopPropagation()
                onDelete(s.id)
              }}
            />
          </div>
        ))}
      </div>
    </div>
  )
}
