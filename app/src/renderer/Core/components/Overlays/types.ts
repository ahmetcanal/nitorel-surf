import type { Snippet } from 'svelte'
import type { Rectangle } from 'electron'

export type OverlayProps = {
  /**
   * Disable portalling and render the component inline
   *
   * @defaultValue false
   */
  disabled?: boolean

  /**
   * The children content to render within the portal.
   */
  children?: Snippet

  /**
   * The initial bounds of the overlay.
   */
  bounds?: Rectangle

  /**
   * Whether the overlay should autofocus the first focusable element when opened.
   *
   * @defaultValue false
   */
  autofocus?: boolean

  /**
   * Whether clicking anywhere in the main window should automatically destroy the overlay.
   *
   * @defaultValue true
   */
  dismissOnWindowClick?: boolean

  /**
   * Called once the overlay document is mounted and ready.
   */
  onReady?: () => void

  /**
   * Called when the overlay is dismissed by an outside click.
   */
  onDismiss?: () => void
}

export type OverlayPopoverProps = {
  /**
   * Whether the popover is open.
   */
  open?: boolean

  /**
   * The position of the popover relative to the trigger.
   */
  position?: 'top' | 'bottom' | 'left' | 'right'

  /**
   * The children content to render within the portal.
   */
  children?: Snippet

  /**
   * The trigger content to render within the portal.
   */
  trigger?: Snippet

  width?: number
  height?: number

  /**
   * Whether the popover should autofocus the first focusable element when opened.
   *
   * @defaultValue false
   */
  autofocus?: boolean
}
