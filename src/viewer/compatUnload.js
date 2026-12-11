// Redirect legacy window "unload" listeners (such as Excalidraw's unmount blur
// hook) to "pagehide" so browsers enforcing Permissions-Policy: unload=() do
// not emit console violations while preserving symmetric add/remove cleanup.
const PATCHED = Symbol.for('locusMap.compatUnload');

export function installUnloadToPagehideCompat(target = typeof window !== 'undefined' ? window : null) {
  if (!target || typeof target.addEventListener !== 'function' || typeof target.removeEventListener !== 'function') {
    return false;
  }
  if (target[PATCHED]) return false;
  const originalAdd = target.addEventListener;
  const originalRemove = target.removeEventListener;
  target.addEventListener = function addEventListenerCompat(type, listener, options) {
    return originalAdd.call(this ?? target, type === 'unload' ? 'pagehide' : type, listener, options);
  };
  target.removeEventListener = function removeEventListenerCompat(type, listener, options) {
    return originalRemove.call(this ?? target, type === 'unload' ? 'pagehide' : type, listener, options);
  };
  Object.defineProperty(target, PATCHED, { value: true });
  return true;
}
