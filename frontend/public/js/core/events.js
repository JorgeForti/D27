/** Bus de eventos de la aplicación (CustomEvent sobre un EventTarget). */

const target = new EventTarget();

export function emit(type, detail = {}) {
  target.dispatchEvent(new CustomEvent(type, { detail }));
}

export function on(type, handler) {
  const listener = (event) => handler(event.detail);
  target.addEventListener(type, listener);
  return () => target.removeEventListener(type, listener);
}

export function once(type, handler) {
  target.addEventListener(type, (event) => handler(event.detail), { once: true });
}
