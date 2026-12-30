// A minimal DOM-builder helper. Written fresh for this repo — deliberately
// tiny (one function) rather than pulling in a framework, matching the
// GameMaker editor's own preference for no-framework DOM code, but this is
// a new, independent implementation (h()/clear() are a common enough pattern
// that there's no meaningful "porting" to speak of; still noted for clarity).
export type Child = Node | string | null | undefined;

export function h(tag: string, attrs: Record<string, unknown> | null, ...children: Child[]): HTMLElement {
  const el = document.createElement(tag);
  if (attrs) {
    for (const [key, value] of Object.entries(attrs)) {
      if (value === undefined || value === null || value === false) continue;
      if (key.startsWith('on') && typeof value === 'function') {
        el.addEventListener(key.slice(2).toLowerCase(), value as EventListener);
      } else if (key === 'checked' || key === 'disabled' || key === 'selected') {
        (el as unknown as Record<string, unknown>)[key] = value;
      } else {
        el.setAttribute(key, String(value));
      }
    }
  }
  for (const child of children) {
    if (child === null || child === undefined) continue;
    el.append(typeof child === 'string' ? document.createTextNode(child) : child);
  }
  return el;
}

export function clear(el: HTMLElement, ...children: Child[]): void {
  el.replaceChildren();
  for (const child of children) {
    if (child === null || child === undefined) continue;
    el.append(typeof child === 'string' ? document.createTextNode(child) : child);
  }
}
