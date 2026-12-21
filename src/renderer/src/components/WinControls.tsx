// Title bar buttons for the frameless editor windows, in the game's style:
// round minimize and maximize buttons, then the game's red close button.
export default function WinControls() {
  const act = (a: 'minimize' | 'maximize' | 'close') => () => void window.poe.ui.window(a)
  return (
    <div className="win-controls">
      <button className="win-btn win-min" title="Minimize" onClick={act('minimize')} />
      <button className="win-btn win-max" title="Maximize" onClick={act('maximize')} />
      <button className="close-x win-close" title="Close" onClick={act('close')}>
        ×
      </button>
    </div>
  )
}
