import {
  Button,
  Dialog,
  DialogActions,
  DialogBody,
  DialogContent,
  DialogSurface,
  DialogTitle,
  MessageBar,
  MessageBarBody,
  MessageBarTitle,
  makeStyles,
  tokens
} from '@fluentui/react-components'
import type { PermissionRequestPayload, PermissionScope } from '@shared/ipc'

const useStyles = makeStyles({
  command: {
    display: 'block',
    whiteSpace: 'pre-wrap',
    wordBreak: 'break-all',
    fontFamily: tokens.fontFamilyMonospace,
    fontSize: tokens.fontSizeBase200,
    backgroundColor: tokens.colorNeutralBackground3,
    padding: tokens.spacingHorizontalM,
    borderRadius: tokens.borderRadiusMedium,
    marginTop: tokens.spacingVerticalS
  },
  detail: { marginBottom: tokens.spacingVerticalS }
})

interface Props {
  request: PermissionRequestPayload | null
  onRespond: (id: string, scope: PermissionScope) => void
}

export function PermissionDialog({ request, onRespond }: Props): JSX.Element {
  const styles = useStyles()
  const open = request !== null

  return (
    <Dialog open={open} modalType="alert">
      <DialogSurface>
        {request && (
          <DialogBody>
            <DialogTitle>{request.title}</DialogTitle>
            <DialogContent>
              {request.destructive && (
                <MessageBar intent="warning">
                  <MessageBarBody>
                    <MessageBarTitle>Potentially destructive</MessageBarTitle>
                    This command can change or stop a process or VM. Review it carefully
                    before approving.
                  </MessageBarBody>
                </MessageBar>
              )}
              <p className={styles.detail}>{request.detail}</p>
              {request.command && <code className={styles.command}>{request.command}</code>}
            </DialogContent>
            <DialogActions>
              <Button appearance="secondary" onClick={() => onRespond(request.id, 'reject')}>
                Reject
              </Button>
              <Button appearance="secondary" onClick={() => onRespond(request.id, 'session')}>
                Approve for session
              </Button>
              <Button
                appearance="primary"
                onClick={() => onRespond(request.id, 'once')}
              >
                {request.destructive ? 'Approve once' : 'Approve'}
              </Button>
            </DialogActions>
          </DialogBody>
        )}
      </DialogSurface>
    </Dialog>
  )
}
