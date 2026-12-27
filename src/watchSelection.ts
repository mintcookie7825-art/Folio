// Wait for a drag to finish before measuring ranges or placing a menu under the pointer.
// Keyboard selection and an existing range adjusted without dragging still update immediately.
export function watchSelection(selector: string, read: () => void, clear: () => void) {
  let dragging = false
  function start(e: PointerEvent) {
    if (e.button === 0 && e.target instanceof Element && e.target.closest(selector)) {
      dragging = true
      clear()
    }
  }
  function end() {
    if (!dragging) return
    dragging = false
    read()
  }
  function change() {
    if (!dragging) read()
  }
  function cancel() {
    dragging = false
    clear()
  }
  document.addEventListener('pointerdown', start)
  document.addEventListener('pointerup', end)
  document.addEventListener('pointercancel', cancel)
  document.addEventListener('selectionchange', change)
  window.addEventListener('blur', cancel)
  return () => {
    document.removeEventListener('pointerdown', start)
    document.removeEventListener('pointerup', end)
    document.removeEventListener('pointercancel', cancel)
    document.removeEventListener('selectionchange', change)
    window.removeEventListener('blur', cancel)
  }
}
