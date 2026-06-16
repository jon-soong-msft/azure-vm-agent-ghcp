import { Badge, Button, Caption1, makeStyles, mergeClasses, tokens } from '@fluentui/react-components'
import {
  CheckmarkCircleFilled,
  DismissCircleRegular,
  ArrowSyncRegular
} from '@fluentui/react-icons'
import type { AuthStatus, CopilotStatus } from '@shared/ipc'
import { WindowControls } from './WindowControls'

const useStyles = makeStyles({
  root: {
    display: 'flex',
    alignItems: 'center',
    gap: tokens.spacingHorizontalM,
    padding: `${tokens.spacingVerticalS} ${tokens.spacingHorizontalS} ${tokens.spacingVerticalS} ${tokens.spacingHorizontalL}`,
    borderBottom: `1px solid ${tokens.colorNeutralStroke2}`,
    backgroundColor: tokens.colorNeutralBackground2
  },
  title: { fontWeight: tokens.fontWeightSemibold, marginRight: 'auto' },
  group: { display: 'flex', alignItems: 'center', gap: tokens.spacingHorizontalXS }
})

function copilotBadge(status: CopilotStatus): { color: 'success' | 'danger' | 'warning'; text: string } {
  switch (status.state) {
    case 'ready':
      return { color: 'success', text: status.model ? `Copilot · ${status.model}` : 'Copilot ready' }
    case 'starting':
      return { color: 'warning', text: 'Copilot starting…' }
    case 'error':
      return { color: 'danger', text: 'Copilot error' }
    default:
      return { color: 'warning', text: 'Copilot idle' }
  }
}

interface Props {
  status: CopilotStatus
  auth: AuthStatus | null
  onReconnect: () => void
  onGithubLogin: () => void
  onAzureLogin: () => void
}

export function StatusBar({ status, auth, onReconnect, onGithubLogin, onAzureLogin }: Props): JSX.Element {
  const styles = useStyles()
  const cp = copilotBadge(status)
  const ghOk = status.state === 'ready' || auth?.github.authenticated
  const azOk = auth?.azure.authenticated

  return (
    <div className={mergeClasses(styles.root, 'app-drag')}>
      <span className={styles.title}>Azure VM Ops</span>

      <Badge appearance="filled" color={cp.color}>
        {cp.text}
      </Badge>

      <div className={styles.group}>
        <Badge
          appearance="tint"
          color={ghOk ? 'success' : 'informative'}
          icon={ghOk ? <CheckmarkCircleFilled /> : <DismissCircleRegular />}
        >
          {ghOk ? `GitHub${auth?.github.login ? ` · ${auth.github.login}` : ''}` : 'GitHub'}
        </Badge>
        {!ghOk && (
          <Button className="app-no-drag" size="small" appearance="primary" onClick={onGithubLogin}>
            Sign in
          </Button>
        )}
      </div>

      <div className={styles.group}>
        <Badge
          appearance="tint"
          color={azOk ? 'success' : 'informative'}
          icon={azOk ? <CheckmarkCircleFilled /> : <DismissCircleRegular />}
        >
          {azOk ? `Azure · ${auth?.azure.subscription ?? 'signed in'}` : 'Azure'}
        </Badge>
        {!azOk && (
          <Button className="app-no-drag" size="small" appearance="primary" onClick={onAzureLogin}>
            az login
          </Button>
        )}
      </div>

      <Button
        className="app-no-drag"
        size="small"
        appearance="subtle"
        icon={<ArrowSyncRegular />}
        onClick={onReconnect}
        title="Reconnect Copilot"
      >
        Reconnect
      </Button>

      {status.state === 'error' && status.message && (
        <Caption1 style={{ color: tokens.colorPaletteRedForeground1, maxWidth: 280 }}>
          {status.message}
        </Caption1>
      )}

      <WindowControls />
    </div>
  )
}
