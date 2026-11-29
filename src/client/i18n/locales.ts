/** `dshMaestroMobileNav` namespace dictionaries: drawer controls. */
export const NS = 'dshMaestroMobileNav'

/**
 * The dictionary: keys, and the copy in both languages.
 *
 * There is no Chinese translation yet, so `zh` points at the same strings
 * instead of carrying a second identical literal block (it did: twelve English
 * lines declared twice, one edit away from drifting apart).
 */
export const en = {
  'open': 'Open directory',
  'close': 'Close directory',
  'backToConversation': 'Back to conversation',
  'previewFullscreen': 'Fullscreen preview',
  'previewExitFullscreen': 'Exit fullscreen',
  'questionExpand': 'Expand answer',
  'questionCollapse': 'Collapse answer',
  'deleteSession': 'Delete session',
  'deleteConfirmTitle': 'Delete session',
  'deleteConfirmDesc': 'Delete "{title}"? Its session log is removed from this machine and cannot be recovered.',
  'deleteConfirmYes': 'Delete',
  'deleteConfirmNo': 'Cancel',
  'deletePending': 'Deleting…',
  'deleteErrorNotFound': 'That session no longer exists. Refresh the list and try again.',
  'deleteErrorBusy': 'That session is still running. Stop it first, then delete it.',
  'deleteErrorResolve': 'Could not tell which session this row belongs to, so nothing was deleted.',
  'deleteErrorGeneric': 'Delete failed: {message}',
} as const

/** Key domain of the `dshMaestroMobileNav` namespace. */
export type MobileNavKey = keyof typeof en

/** Chinese registration: the English strings until a translation lands. */
export const zh: Record<MobileNavKey, string> = en
