import type { Context as ClientContext } from '@deepseek-ai/cordis'
import { EDITOR_SELECTOR } from '../core/composer-dom.ts'
import { installMobileEffect } from './phone-chrome.ts'

/**
 * Keep every line of multi-line text inserted into the composer.
 *
 * Android's long-press Paste and a keyboard's clipboard chip arrive as a
 * `beforeinput` with `inputType: 'insertText'`, not as a `paste`. Once an input
 * method has typed into the editor, the host's Lexical writes only the first line
 * of such an insertion and drops the rest (measured on DSH 0.4.0-rc.1: "xin L1"
 * for "L1\nL2\nL3"). Its paste path has no such loss, so the text is sent there.
 * Upstream report: https://github.com/deepseek-ai/deepseek-harness/discussions/8823
 */

/**
 * Is this insertion one the host would truncate?
 * @param event - the `beforeinput` fields the decision reads.
 * @returns true when the text must go through the paste path instead.
 */
export function isMultilineInsert(
  event: Pick<InputEvent, 'inputType' | 'data' | 'isTrusted' | 'defaultPrevented'>,
): boolean {
  if (!event.isTrusted || event.defaultPrevented || event.inputType !== 'insertText') return false
  // A lone "\n" is the host's own newline command.
  return event.data !== null && event.data !== '\n' && event.data.includes('\n')
}

/** A paste event carrying `text`, or null where the engine drops the payload. */
function pasteEventOf(text: string): ClipboardEvent | null {
  if (typeof DataTransfer !== 'function' || typeof ClipboardEvent !== 'function') return null
  const clipboardData = new DataTransfer()
  clipboardData.setData('text/plain', text)
  const event = new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true })
  return event.clipboardData?.getData('text/plain') === text ? event : null
}

/**
 * Send multi-line insertions in the composer through the host's paste path.
 * @param ctx - client root context.
 */
export function installComposerMultilineInsert(ctx: ClientContext): void {
  installMobileEffect(ctx, 'dsh-maestro-mobile: composer multi-line insert', () => {
    const onBeforeInput = (event: InputEvent): void => {
      if (!isMultilineInsert(event) || !(event.target instanceof Element)) return
      const editor = event.target.closest(EDITOR_SELECTOR)
      if (editor === null) return
      const paste = pasteEventOf(event.data ?? '')
      // No usable paste event: leave the insertion to the host rather than lose it all.
      if (paste === null) return
      event.preventDefault()
      event.stopPropagation()
      editor.dispatchEvent(paste)
    }
    document.addEventListener('beforeinput', onBeforeInput, true)
    return () => document.removeEventListener('beforeinput', onBeforeInput, true)
  })
}
