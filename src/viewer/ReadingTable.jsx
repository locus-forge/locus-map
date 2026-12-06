import React, { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { diagramLanguage } from '../adapter/cards/labels.js';
import { indexModel } from '../contract/index.js';
import { DockedInspector } from './Inspector.jsx';
import './readingTable.css';

function Cell({ value }) {
  if (typeof value !== 'object') return value ?? null;
  return <><span data-tone={value.tone}>{value.text}</span>{value.subtext && <small>{value.subtext}</small>}</>;
}

export function ReadingTable({ table, model, routeNode, editor, assetUrls, originalBinding, detailTargets,
  onOpenDetails, onError, canvasAttachments, onOpenCanvas, resolveDetailPreview, PreviewComponent, renderCanvas }) {
  const ru = diagramLanguage(model) === 'ru';
  const defaultMode = routeNode ? 'canvas' : table.defaultMode ?? 'table';
  const [mode, setMode] = useState(defaultMode);
  const [filter, setFilter] = useState(null);
  const [focus, setFocus] = useState(routeNode ? { kind: 'node', id: routeNode } : null);
  const [previousRoute, setPreviousRoute] = useState(routeNode);
  const pendingReveal = useRef(null);
  const selectedRow = useRef(null);
  const indexes = useMemo(() => indexModel(model), [model]);
  const selected = focus?.kind === 'node' ? focus.id : null;
  const shown = filter === null ? table.rows : table.rows.filter(row => row.filter === filter);

  if (previousRoute !== routeNode) {
    setPreviousRoute(routeNode);
    setMode(defaultMode);
    setFocus(routeNode ? { kind: 'node', id: routeNode } : null);
    setFilter(null);
  }
  const selectNode = useCallback(id => {
    setFocus({ kind: 'node', id });
    const row = table.rows.find(item => item.nodeId === id);
    if (row) setFilter(current => current === row.filter ? current : null);
  }, [table]);
  useLayoutEffect(() => {
    if (mode === 'table') selectedRow.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [mode, selected]);

  function showCanvas(id, inspect) {
    flushSync(() => setMode('canvas'));
    if (!editor.current) {
      pendingReveal.current = { id, inspect };
      return;
    }
    reveal(id, inspect);
  }
  function reveal(id, inspect) {
    try {
      editor.current.api.refresh?.();
      if (id) {
        try {
          editor.current.prepareLocation(id)();
        } catch (error) {
          if (inspect) throw error;
          return;
        }
        if (inspect) editor.current.inspectNode(id);
      }
    } catch (error) { onError(error); }
  }
  const wrapEditor = useCallback(installed => ({
    ...installed,
    prepareLocation(id, camera) {
      const commit = installed.prepareLocation(id, camera);
      return () => {
        if (id) {
          flushSync(() => {
            setMode('canvas');
            selectNode(id);
          });
          installed.api.refresh?.();
        }
        commit();
      };
    },
  }), [selectNode]);
  function choose(next) {
    if (next.kind === 'node') selectNode(next.id);
    else setFocus(next);
  }
  function changeFilter(id) {
    setFilter(id);
    if (id && !table.rows.some(row => row.nodeId === selected && row.filter === id)) setFocus(null);
  }
  function navigateRow(event, index) {
    if (event.key === 'Enter') {
      event.preventDefault();
      selectNode(shown[index].nodeId);
      return;
    }
    if (!['ArrowDown', 'ArrowUp'].includes(event.key)) return;
    event.preventDefault();
    const next = Math.max(0, Math.min(shown.length - 1, index + (event.key === 'ArrowDown' ? 1 : -1)));
    event.currentTarget.closest('tbody').rows[next].querySelector('button').focus();
    selectNode(shown[next].nodeId);
  }
  const tableOpen = mode === 'table';
  function finishPendingReveal() {
    const pending = pendingReveal.current;
    pendingReveal.current = null;
    if (pending && !tableOpen) reveal(pending.id, pending.inspect);
  }
  const tabStop = shown.some(row => row.nodeId === selected) ? selected : shown[0]?.nodeId;
  return <>
    <div className="lm-reading-mode" role="group" aria-label={ru ? 'Режим просмотра' : 'Reading mode'}>
      <button type="button" aria-pressed={tableOpen} onClick={() => {
        pendingReveal.current = null;
        setMode('table');
      }}>{ru ? 'Таблица' : 'Table'}</button>
      <button type="button" aria-pressed={!tableOpen}
        onClick={() => tableOpen && showCanvas(selected, false)}>{ru ? 'Связи' : 'Diagram'}</button>
    </div>
    <div className="lm-reading-body">
      {renderCanvas({ hidden: tableOpen, onSelectNode: selectNode, onInstalled: finishPendingReveal, wrapEditor })}
      <div className="lm-reading-split" hidden={!tableOpen}>
        <div className="lm-reading-index">
          {table.filters && <div className="lm-table-filters" role="group" aria-label={ru ? 'Фильтры' : 'Filters'}>
            {[{ id: null, label: table.filters.allLabel ?? (ru ? 'Все' : 'All') }, ...table.filters.options].map(({ id, label }) =>
              <button key={id ?? ''} type="button" aria-pressed={filter === id} onClick={() => changeFilter(id)}>
                {label} <span>{id === null ? table.rows.length : table.rows.filter(row => row.filter === id).length}</span>
              </button>)}
          </div>}
          <table aria-label={model.title}><thead><tr>{table.columns.map(column =>
            <th key={column.id} scope="col" data-align={column.align}>{column.label}</th>)}</tr></thead>
            <tbody>{shown.map((row, index) => {
              const firstColumn = table.columns.find(column => Object.hasOwn(row.cells, column.id));
              return <tr key={row.nodeId} ref={selected === row.nodeId ? selectedRow : null}
                data-current={selected === row.nodeId || undefined} data-divider={row.dividerBefore || undefined} onClick={() => selectNode(row.nodeId)}>
                {table.columns.map(column => {
                  const value = Object.hasOwn(row.cells, column.id) ? row.cells[column.id] : undefined;
                  const content = <Cell value={value} />;
                  return <td key={column.id} data-align={column.align}>
                    {column === firstColumn
                      ? <button type="button" tabIndex={tabStop === row.nodeId ? 0 : -1} aria-pressed={row.nodeId === selected}
                        title={indexes.nodesById.get(row.nodeId).label} onKeyDown={event => navigateRow(event, index)}>{content}</button>
                      : content}
                  </td>;
                })}
              </tr>;
            })}</tbody>
          </table>
        </div>
        {focus && tableOpen && <DockedInspector key={focus.kind + ':' + focus.id} {...{ model, focus, indexes, assetUrls, originalBinding, onOpenDetails, canvasAttachments, onOpenCanvas, resolveDetailPreview, PreviewComponent }}
          detailTarget={detailTargets?.get(focus.id)} onChoose={choose} onShowDiagram={id => showCanvas(id, true)} />}
      </div>
    </div>
  </>;
}
