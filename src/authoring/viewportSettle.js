// Regular Chrome applies --start-fullscreen asynchronously: a page that loads quickly can still see
// the window without its final height (observed: 1440x813, then 1440x900 about 1.5 s later).
// Wait a bounded time for the requested CSS size; the caller then compares the returned size
// exactly, so a browser that never reaches it is still refused. The limit leaves room for a loaded
// machine and stays far inside the build timeout.
export async function settledViewport(expected, {
  read = () => ({ width: globalThis.innerWidth, height: globalThis.innerHeight }),
  now = () => performance.now(),
  sleep = ms => new Promise(resolve => setTimeout(resolve, ms)),
  timeoutMs = 10000, intervalMs = 25,
} = {}) {
  const deadline = now() + timeoutMs;
  let observed = read();
  while ((observed.width !== expected.width || observed.height !== expected.height) && now() < deadline) {
    await sleep(intervalMs);
    observed = read();
  }
  return observed;
}
