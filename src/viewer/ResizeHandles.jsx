import React from 'react';

export function ResizeHandles({ geometry, startDrag, finishDrag, preview = false, fitHeight = false }) {
  return <div className="lm-inspector-resize" data-preview={preview || undefined} data-fit-height={fitHeight || undefined} style={geometry} aria-hidden="true">
    {['n', 'e', 's', 'w', 'ne', 'se', 'sw', 'nw'].map(edge =>
      <span key={edge} data-resize-edge={edge} style={{ cursor: edge + '-resize' }}
        onPointerDown={startDrag} onLostPointerCapture={finishDrag} />)}
  </div>;
}
