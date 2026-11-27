// The one input layer (build rule 8): it turns devices into actions. No other file listens for keys,
// the mouse or touch. The screens mark what a control does with data-action="<action name>", and this
// file reports that action when the control is used. Touch is added here later, the same way.

/**
 * Starts listening. Buttons work with the mouse and with the keyboard (Tab, then Enter or Space),
 * because the browser turns both into the same "click".
 * @param {HTMLElement} root              the element the whole game is drawn in
 * @param {(action: string) => void} onAction  called with an action name from input/actions.js
 * @returns {void}
 */
export function startInput(root, onAction) {
  root.addEventListener('click', (event) => {
    const target = event.target instanceof Element ? event.target.closest('[data-action]') : null;
    if (!target || !root.contains(target)) return;
    if (target instanceof HTMLButtonElement && target.disabled) return;
    const action = target.getAttribute('data-action');
    if (action) onAction(action);
  });
}
