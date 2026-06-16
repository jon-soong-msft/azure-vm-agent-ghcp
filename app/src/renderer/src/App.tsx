import { makeStyles, MessageBar, MessageBarActions, MessageBarBody, MessageBarTitle, Button, tokens } from '@fluentui/react-components'
import { StatusBar } from './components/StatusBar'
import { MessageList } from './components/MessageList'
import { Composer } from './components/Composer'
import { PermissionDialog } from './components/PermissionDialog'
import { SessionSidebar } from './components/SessionSidebar'
import { useChat } from './useChat'

const useStyles = makeStyles({
  app: {
    height: '100%',
    display: 'flex',
    flexDirection: 'column',
    backgroundColor: tokens.colorNeutralBackground1
  },
  body: { flex: 1, display: 'flex', flexDirection: 'row', minHeight: 0 },
  main: { flex: 1, display: 'flex', flexDirection: 'column', minWidth: 0 },
  banner: { margin: `${tokens.spacingVerticalS} ${tokens.spacingHorizontalL}` }
})

export function App(): JSX.Element {
  const styles = useStyles()
  const chat = useChat()

  const connected = chat.status.state === 'ready'
  const device = chat.deviceInfo

  return (
    <div className={styles.app}>
      <StatusBar
        status={chat.status}
        auth={chat.auth}
        onReconnect={chat.reconnect}
        onGithubLogin={chat.githubLogin}
        onAzureLogin={chat.azureLogin}
      />

      {device && device.method === 'device' && device.userCode && (
        <MessageBar intent="info" className={styles.banner}>
          <MessageBarBody>
            <MessageBarTitle>Finish GitHub sign-in</MessageBarTitle>
            Enter code <strong>{device.userCode}</strong> at {device.verificationUri}
          </MessageBarBody>
          <MessageBarActions>
            <Button
              size="small"
              onClick={() => device.verificationUri && window.api.openExternal(device.verificationUri)}
            >
              Open page
            </Button>
          </MessageBarActions>
        </MessageBar>
      )}

      {device && device.method === 'device' && !device.userCode && device.message && (
        <MessageBar intent="warning" className={styles.banner}>
          <MessageBarBody>
            <MessageBarTitle>GitHub sign-in</MessageBarTitle>
            {device.message}
          </MessageBarBody>
        </MessageBar>
      )}

      <div className={styles.body}>
        <SessionSidebar
          sessions={chat.sessions}
          activeId={chat.activeId}
          disabled={!connected}
          onSelect={chat.selectSession}
          onNew={chat.newSession}
          onDelete={chat.deleteSession}
        />
        <div className={styles.main}>
          <MessageList items={chat.items} busy={chat.busy} thinking={chat.thinking} />
          <Composer
            busy={chat.busy}
            disabled={!connected}
            onSend={chat.sendPrompt}
            onStop={chat.abort}
          />
        </div>
      </div>

      <PermissionDialog request={chat.currentPermission} onRespond={chat.respondPermission} />
    </div>
  )
}
