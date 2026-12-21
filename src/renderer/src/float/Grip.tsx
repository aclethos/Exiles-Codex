/** Bottom-right corner grip for resizing a frameless, transparent window. */
export default function Grip() {
  const down = (e: React.MouseEvent) => {
    e.preventDefault()
    const sx = e.screenX, sy = e.screenY, w = window.innerWidth, h = window.innerHeight
    let frame = 0
    const move = (m: MouseEvent) => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => window.poe.ui.size(w + m.screenX - sx, h + m.screenY - sy))
    }
    const up = () => {
      window.removeEventListener('mousemove', move)
      window.removeEventListener('mouseup', up)
    }
    window.addEventListener('mousemove', move)
    window.addEventListener('mouseup', up)
  }
  return <div className="grip" data-grab title="Drag to resize" onMouseDown={down} />
}
