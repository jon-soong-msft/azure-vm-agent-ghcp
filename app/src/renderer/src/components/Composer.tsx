import { useState, type KeyboardEvent } from 'react'
import { Button, Textarea, makeStyles, tokens } from '@fluentui/react-components'
import { SendRegular, StopRegular } from '@fluentui/react-icons'

const useStyles = makeStyles({
  root: {
    display: 'flex',
    gap: tokens.spacingHorizontalS,
    alignItems: 'flex-end',
    padding: tokens.spacingHorizontalL,
    borderTop: `1px solid ${tokens.colorNeutralStroke2}`,
    backgroundColor: tokens.colorNeutralBackground2
  },
  input: { flex: 1 }
})

interface Props {
  busy: boolean
  disabled: boolean
  onSend: (text: string) => void
  onStop: () => void
}

export function Composer({ busy, disabled, onSend, onStop }: Props): JSX.Element {
  const styles = useStyles()
  const [value, setValue] = useState('')

  const submit = (): void => {
    if (!value.trim() || busy || disabled) return
    onSend(value)
    setValue('')
  }

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>): void => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      submit()
    }
  }

  return (
    <div className={styles.root}>
      <Textarea
        className={styles.input}
        resize="vertical"
        value={value}
        disabled={disabled}
        placeholder={
          disabled
            ? 'Connect Copilot to start chatting…'
            : 'Ask about Azure, or triage / remediate a VM. Enter to send, Shift+Enter for a new line.'
        }
        onChange={(_e, data) => setValue(data.value)}
        onKeyDown={onKeyDown}
      />
      {busy ? (
        <Button appearance="secondary" icon={<StopRegular />} onClick={onStop}>
          Stop
        </Button>
      ) : (
        <Button
          appearance="primary"
          icon={<SendRegular />}
          onClick={submit}
          disabled={disabled || !value.trim()}
        >
          Send
        </Button>
      )}
    </div>
  )
}
