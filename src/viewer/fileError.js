export const NETWORK_SERVER_HINT = 'The local viewer server may be unreachable or stopped.';
export const STALE_LAUNCH_HINT = 'The viewer may have restarted. Choose Locus Map home at the top left to browse. To save, use the current writable link from locus-map view.';

export function isNetworkFetchError(error, depth = 0) {
  if (!error || typeof error !== 'object' || depth > 4) return false;
  const text = String(error.message ?? '').trim();
  if (text && ((error.name === 'TypeError' && /failed to fetch|load failed|networkerror/iu.test(text))
    || /^failed to fetch$/iu.test(text))) {
    return true;
  }
  return Boolean(error.cause && isNetworkFetchError(error.cause, depth + 1));
}

export function isStaleLaunchError(error, depth = 0) {
  if (!error || typeof error !== 'object' || depth > 4) return false;
  if (error.code === 'PROJECT_ADDRESS_NOT_FOUND' && /Unknown project for this launch/iu.test(String(error.message ?? ''))) {
    return true;
  }
  return Boolean(error.cause && isStaleLaunchError(error.cause, depth + 1));
}

export function errorHint(error, cause = error?.diagnostics?.[0] ?? error) {
  if (error?.hint) return error.hint;
  if (isNetworkFetchError(error) || isNetworkFetchError(cause)) return NETWORK_SERVER_HINT;
  if (isStaleLaunchError(error) || isStaleLaunchError(cause)) return STALE_LAUNCH_HINT;
  return undefined;
}

export function describeLinkedMarkdownError(error) {
  const message = typeof error?.message === 'string' && error.message.trim()
    ? error.message.trim()
    : 'Could not read the original Markdown.';
  const hint = errorHint(error);
  if (hint && !message.includes(hint)) {
    const suffix = /[.!?]$/u.test(message) ? ' ' : '. ';
    return `${message}${suffix}${hint}`;
  }
  return message;
}

const trimTrailingSlashes = value => value.replace(/\/+$/u, '');

function joinTargetPath(base, relative) {
  if (!base) return relative;
  const prefix = trimTrailingSlashes(base);
  if (!prefix) return relative;
  return `${prefix}/${relative}`;
}

/** Resolve the most informative target file path available for an open/save error. */
export function targetFilePath(catalog, route, { saved, file } = {}) {
  if (typeof saved?.documentPath === 'string' && saved.documentPath) return saved.documentPath;
  const member = route?.map ? catalog?.documents?.find(item => item.id === route.map) : null;
  if (typeof member?.documentPath === 'string' && member.documentPath) return member.documentPath;
  const relative = member?.relativePath
    || (typeof saved?.path === 'string' && saved.path)
    || (typeof route?.map === 'string' && /\.(?:locus-map\.json|excalidraw)$/u.test(route.map) ? route.map : null);
  if (relative) {
    if (relative.startsWith('/')) return relative;
    const base = catalog?.library?.path
      || (catalog?.library ? (catalog.library.folder ?? '.locus-map') : catalog?.folder);
    return joinTargetPath(base, relative);
  }
  if (typeof file?.name === 'string' && file.name) return file.name;
  return null;
}

/** Attach file path and network guidance to an error without mutating the original object. */
export function attachFileErrorContext(error, filePath) {
  if (!error || typeof error !== 'object') return error;
  const cause = error.diagnostics?.[0] ?? error;
  const resolvedPath = error.nestedCanvas ? error.filePath : (error.filePath || filePath || undefined);
  const hint = errorHint(error, cause);
  if (resolvedPath === error.filePath && hint === error.hint) return error;
  const next = Object.assign(new Error(error.message), error);
  next.name = error.name;
  if (error.cause !== undefined) next.cause = error.cause;
  if (resolvedPath) next.filePath = resolvedPath;
  if (hint) next.hint = hint;
  return next;
}
