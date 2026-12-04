/** Nonblocking inspection messages for the viewer and its Save status. */
export function sceneWarningMessages(result) {
  if (!result?.valid) return [];
  return (result.diagnostics ?? []).filter(item => item.severity === 'warning'
    && (item.code !== 'ROUTE_COMPARISON_LIMIT' || item.searchReduced === true)).map(item => ({
    code: item.code,
    path: item.path,
    message: item.code === 'ROUTE_COMPARISON_LIMIT'
      ? 'Route search stopped early. A safe route is kept, but a shorter route may exist. You can save this diagram.'
      : item.message,
  }));
}
