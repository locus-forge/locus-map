import React, { useLayoutEffect, useRef } from 'react';
import { hasHtmlOriginal } from '../contract/readingMaterials.js';
import { htmlFrameUrlFor, htmlUrlFor, materialTabLabels } from './details/ReadingFiles.jsx';
import { itemMaterials, itemSources } from './itemReading.js';

export function ItemMenu({ point, reading, focus, item, target, originalBinding, onSelect, onOpenCanvas, onOpenDetails, onDismiss }) {
  const ref = useRef(null);
  const ids = itemMaterials(reading, item.id);
  const { sourceCount } = itemSources(reading, ids, item);
  useLayoutEffect(() => {
    const menu = ref.current;
    const stage = menu.parentElement;
    const place = () => {
      menu.style.left = Math.max(4, Math.min(point.x, stage.clientWidth - menu.offsetWidth - 4)) + 'px';
      menu.style.top = Math.max(4, Math.min(point.y, stage.clientHeight - menu.offsetHeight - 4)) + 'px';
    };
    place();
    const observer = new ResizeObserver(place);
    observer.observe(stage);
    observer.observe(menu);
    menu.querySelector('button').focus({ preventScroll: true });
    const outside = event => { if (!menu.contains(event.target)) onDismiss(); };
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('focusin', outside, true);
    return () => {
      observer.disconnect();
      document.removeEventListener('pointerdown', outside, true);
      document.removeEventListener('focusin', outside, true);
    };
  }, [point, onDismiss]);

  return <div className="lm-item-menu" ref={ref} role="group" aria-label="Item actions">
    <button type="button" onClick={() => onSelect({})}>Inspect</button>
    {materialTabLabels(ids, reading?.files).map(({ id, label, title }) => {
      const file = reading.files[id];
      if (file.kind === 'canvas') {
        return <React.Fragment key={id}>
          <button type="button" onClick={() => onSelect({ preview: { file } })}>Preview: {label}</button>
          {onOpenCanvas && <button type="button" onClick={() => {
            onDismiss();
            onOpenCanvas(file.canvasId, { file, focus });
          }}>Open full canvas: {label}</button>}
        </React.Fragment>;
      }
      const htmlFrameHref = hasHtmlOriginal(file) ? htmlFrameUrlFor(originalBinding?.originalHtmlFrameUrls, 'file', id) : undefined;
      const htmlOpenHref = hasHtmlOriginal(file) ? htmlUrlFor(originalBinding?.originalHtmlUrls, 'file', id) : undefined;
      if (htmlFrameHref) {
        return <React.Fragment key={id}>
          <button type="button" title={title} onClick={() => onSelect({ htmlPreview: { file, frameHref: htmlFrameHref, href: htmlOpenHref } })}>Preview HTML: {label}</button>
          <button type="button" title={title} onClick={() => onSelect({ initialMaterialId: id })}>{label}</button>
        </React.Fragment>;
      }
      return <button type="button" key={id} title={title}
        onClick={() => onSelect({ initialMaterialId: id })}>{label}</button>;
    })}
    {target && !target.disabled && <button type="button" onClick={() => onSelect({ preview: { target } })}>Preview: {target.title}</button>}
    {target && !target.disabled && onOpenDetails && <button type="button" onClick={() => {
      onDismiss();
      onOpenDetails(target.destination ?? target.viewId);
    }}>Open diagram: {target.title}</button>}
    {sourceCount > 0 && <button type="button" onClick={() => onSelect({ showSources: true })}>Sources</button>}
  </div>;
}
