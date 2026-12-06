import { hasSketchImage } from '../bundle/sketch.js';

export function decodeDrawingImage(file) {
  const image = new Image();
  image.src = file.dataURL;
  return image.decode().then(() => image, () => {
    throw new Error('An embedded image could not be opened. The drawing was left unchanged.');
  });
}

export function drawingSettled(state) {
  return !(state.isLoading || state.editingTextElement || state.editingFrame || state.newElement || state.multiElement
    || state.isResizing || state.isRotating || state.selectedElementsAreBeingDragged || state.pendingImageElementId);
}

export function trackImageInsertions(initial, inserting) {
  // Excalidraw attaches image bytes before replacing the temporary square with
  // the decoded image dimensions. Keep each new insertion pending independently.
  let seen = new Set(initial.filter(el => el.type === 'image' && !el.isDeleted).map(el => el.id));
  return (elements, state, files, editorBusy, recapture) => {
    const present = new Set();
    let ready = true;
    for (const el of elements) {
      if (el.isDeleted || el.type !== 'image') continue;
      present.add(el.id);
      if (el.status === 'error') { inserting.delete(el.id); ready = false; continue; }
      const attached = hasSketchImage(el, files);
      if (attached && seen.has(el.id) && !inserting.has(el.id)) continue;
      let item = inserting.get(el.id);
      const placeholder = 100 / state.zoom.value;
      if (!item && (!attached || (editorBusy && el.width === placeholder && el.height === placeholder))) {
        item = {};
        inserting.set(el.id, item);
      }
      if (item && (state.pendingImageElementId === el.id || state.newElement?.id === el.id)) item.userPlaced = true;
      if (!attached || (!el.width && !el.height)) { ready = false; continue; }
      if (item && !item.userPlaced) {
        if (item.file !== files[el.fileId].dataURL) {
          item.file = files[el.fileId].dataURL;
          item.image = null;
          const source = item.file;
          decodeDrawingImage(files[el.fileId]).then(image => {
            if (item.file === source) {
              item.image = image;
              recapture();
            }
          }).catch(() => { /* The native editor also reports an unreadable live image. */ });
        }
        // Native automatic placement fits the decoded image to half the viewport
        // (Excalidraw 0.18.1 initializeImageDimensions). A hover or resize can
        // already have changed both the cursor and placeholder before this point.
        const image = item.image;
        const displayedHeight = image && Math.min(image.naturalHeight, Math.max(state.height - 120, 160),
          Math.floor(state.height * 0.5) / state.zoom.value);
        if (editorBusy || !image || el.height !== displayedHeight
          || el.width !== displayedHeight * (image.naturalWidth / image.naturalHeight)) {
          ready = false;
          continue;
        }
      }
      inserting.delete(el.id);
    }
    for (const id of inserting.keys()) if (!present.has(id)) inserting.delete(id);
    seen = present;
    return ready && !editorBusy;
  };
}

export function imageToolBusy(hostEl) {
  return hostEl?.querySelector('canvas.interactive')?.style.cursor === 'wait';
}
