import { useEffect, useState } from 'react'
import { makeStyles, mergeClasses, tokens } from '@fluentui/react-components'
import {
  DismissRegular,
  SquareRegular,
  SquareMultipleRegular,
  SubtractRegular
} from '@fluentui/react-icons'

const useStyles = makeStyles({
  root: {
    display: 'flex',
    alignItems: 'center',
    gap: tokens.spacingHorizontalXXS,
    marginLeft: tokens.spacingHorizontalXS
  },
  btn: {
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    width: '38px',
    height: '28px',
    padding: 0,
    border: 'none',
    borderRadius: tokens.borderRadiusMedium,
    cursor: 'pointer',
    backgroundColor: 'transparent',
    color: tokens.colorNeutralForeground2,
    fontSize: tokens.fontSizeBase300,
    ':hover': { backgroundColor: tokens.colorNeutralBackground3Hover },
    ':active': { backgroundColor: tokens.colorNeutralBackground3Pressed }
  },
  close: {
    ':hover': {
      backgroundColor: tokens.colorPaletteRedBackground3,
      color: tokens.colorNeutralForegroundOnBrand
    },
    ':active': { backgroundColor: tokens.colorPaletteRedBackground3 }
  }
})

/** Custom minimize / maximize-restore / close controls for the frameless window. */
export function WindowControls(): JSX.Element {
  const styles = useStyles()
  const [maximized, setMaximized] = useState(false)

  useEffect(() => {
    void window.api.windowIsMaximized().then(setMaximized)
    return window.api.onWindowMaximized(setMaximized)
  }, [])

  return (
    <div className={mergeClasses(styles.root, 'app-no-drag')}>
      <button
        className={styles.btn}
        title="Minimize"
        aria-label="Minimize"
        onClick={() => window.api.windowMinimize()}
      >
        <SubtractRegular />
      </button>
      <button
        className={styles.btn}
        title={maximized ? 'Restore' : 'Maximize'}
        aria-label={maximized ? 'Restore' : 'Maximize'}
        onClick={() => window.api.windowToggleMaximize()}
      >
        {maximized ? <SquareMultipleRegular /> : <SquareRegular />}
      </button>
      <button
        className={mergeClasses(styles.btn, styles.close)}
        title="Close"
        aria-label="Close"
        onClick={() => window.api.windowClose()}
      >
        <DismissRegular />
      </button>
    </div>
  )
}
