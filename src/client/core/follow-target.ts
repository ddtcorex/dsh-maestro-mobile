/**
 * Which element the swipe follow paints.
 *
 * The follow captures the drawer column when the stroke arms and then writes an
 * inline `transform` to it on every move sample. The host swaps that column's
 * subtree when the drawer opens (a 280px drawer versus the 206px rail), and a
 * React re-render can replace the node itself: the element captured at the arm
 * is then detached, its inline styles stop painting, and the drawer jumps to its
 * resting position mid-stroke while the finger is still down (measured on
 * 0.2.3-alpha.3 through probe:swipe: the arm opened the drawer, the current
 * column read `transform: none`, and no pointercancel had fired).
 *
 * Resolving per paint is not an option either: a fresh `querySelector` per move
 * sample would pay a document scan on every frame of the gesture. This keeps the
 * captured node while it is still in the document and only re-resolves when the
 * host has replaced it.
 */
export interface FollowTarget<T extends { readonly isConnected: boolean }> {
  /** The element to paint, or null when neither the captured nor a live one exists. */
  readonly node: T | null
  /** True when the captured node was detached and the result is the live one. */
  readonly rebound: boolean
}

/**
 * Pick the element a follow sample paints.
 * @param captured - the element captured when the stroke armed, if any.
 * @param live - resolves the current drawer, called only when the captured node is gone.
 * @returns the node to paint and whether it replaced the captured one.
 */
export function followTarget<T extends { readonly isConnected: boolean }>(
  captured: T | null,
  live: () => T | null,
): FollowTarget<T> {
  if (captured !== null && captured.isConnected) return { node: captured, rebound: false }
  const node = live()
  return { node, rebound: node !== null && node !== captured }
}
