import { isPageLegendElement, pageGroupId } from '../adapter/page.js';
import { isGuideKeyElement } from '../adapter/presentation.js';

/** Identify generated Draw legend key elements that belong in the viewer popover rather than on the interactive canvas. */
export function isCanvasLegendElement(model, element) {
  return Boolean(element) && (isPageLegendElement(model, element) || isGuideKeyElement(model, element));
}

export function filterCanvasLegendElements(model, elements) {
  if (!Array.isArray(elements)) return [];
  const filtered = elements.filter(element => !isCanvasLegendElement(model, element));
  return filtered.length === elements.length ? elements : filtered;
}

/** Snapshot retained generated legend elements before adapting display, preserving order and page-group anchor. */
export function extractRetainedLegend(model, elements) {
  const items = [];
  let lastVisibleId = null;
  let pageTitleAnchor = null;
  for (const element of Array.isArray(elements) ? elements : []) {
    if (isCanvasLegendElement(model, element)) {
      items.push({
        element: structuredClone(element),
        afterId: lastVisibleId,
        isPageLegend: isPageLegendElement(model, element),
      });
    } else {
      lastVisibleId = element?.id ?? lastVisibleId;
      const mark = element?.customData?.locusMap;
      if (!element?.isDeleted && mark?.kind === 'page' && mark.role === 'title'
        && Number.isFinite(element.x) && Number.isFinite(element.y)) {
        pageTitleAnchor = { id: element.id, x: element.x, y: element.y };
      }
    }
  }
  return {
    items,
    ids: new Set(items.map(item => item.element.id)),
    pageTitleAnchor,
  };
}

/** Recombine hidden retained legend elements with visible editor elements for admission, repair and save. */
export function mergeRetainedLegend(model, visibleElements, retained) {
  if (!retained?.items?.length) return visibleElements;
  const presentIds = new Set(visibleElements.map(element => element?.id));
  const pending = retained.items.filter(item => !presentIds.has(item.element.id));
  if (!pending.length) return visibleElements;

  let dx = 0, dy = 0;
  const pageGroup = model?.id ? pageGroupId(model) : null;
  if (retained.pageTitleAnchor) {
    const currentTitle = visibleElements.find(element => !element?.isDeleted && element?.id === retained.pageTitleAnchor.id);
    if (currentTitle && Number.isFinite(currentTitle.x) && Number.isFinite(currentTitle.y)) {
      dx = currentTitle.x - retained.pageTitleAnchor.x;
      dy = currentTitle.y - retained.pageTitleAnchor.y;
    }
  }

  const materialize = item => {
    const copy = structuredClone(item.element);
    if (item.isPageLegend && (dx !== 0 || dy !== 0) && pageGroup && copy.groupIds?.includes(pageGroup)) {
      copy.x += dx;
      copy.y += dy;
    }
    return copy;
  };

  const leading = [];
  const afterMap = new Map();
  for (const item of pending) {
    if (item.afterId === null) {
      leading.push(materialize(item));
    } else {
      const list = afterMap.get(item.afterId) ?? [];
      list.push(materialize(item));
      afterMap.set(item.afterId, list);
    }
  }

  const merged = [...leading];
  for (const element of visibleElements) {
    merged.push(element);
    const trailing = afterMap.get(element?.id);
    if (trailing) {
      merged.push(...trailing);
      afterMap.delete(element.id);
    }
  }
  for (const leftover of afterMap.values()) merged.push(...leftover);
  return merged;
}
