import React, { useLayoutEffect, useRef } from 'react';
import { ControlIcon } from './ControlIcon.jsx';
import { useHeaderMenu } from './useHeaderMenu.js';

export function ProjectTabs({ projects, selected, onSelect }) {
  if (!projects?.length) return null;
  if (projects.length === 1 && projects[0].id === selected) return <div className="lm-project-single" title={projects[0].name}>{projects[0].name}</div>;
  return <ProjectNavigation projects={projects} selected={selected} onSelect={onSelect} />;
}

function ProjectNavigation({ projects, selected, onSelect }) {
  const current = projects.find(project => project.id === selected);
  const collapsible = projects.length > 3;
  const { id, menu, trigger, open, close, toggle } = useHeaderMenu({ responsive: collapsible });
  const strip = useRef(null);
  const search = useRef({ prefix: '', time: 0 });

  useLayoutEffect(() => {
    if (!open) return;
    search.current = { prefix: '', time: 0 };
    const list = strip.current;
    // Use the mounted rail. It may have been resized or replaced by a standalone diagram list.
    const rail = menu.current.closest('.lm-view-chain')?.querySelector(':scope > .lm-chain-current > .lm-project-navigation');
    if (rail) {
      list.style.left = '6px';
      list.style.width = rail.offsetWidth - 12 + 'px';
    }
    const active = list.querySelector('[aria-current]') ?? list.firstElementChild;
    active.focus({ preventScroll: true });
    active.scrollIntoView({ block: 'nearest' });
    return () => {
      list.style.left = '';
      list.style.width = '';
    };
  }, [open, menu]);

  function move(event) {
    if (event.altKey || event.ctrlKey || event.metaKey || event.isComposing) return;
    const { key } = event;
    if (key === 'Tab' && open) {
      trigger.current.focus({ preventScroll: true });
      close();
      return;
    }
    const options = Array.from(strip.current.children);
    const index = options.indexOf(event.target);
    let next;
    if (key === 'Home') next = 0;
    else if (key === 'End') next = options.length - 1;
    else if (key === 'ArrowDown') next = (index + 1) % options.length;
    else if (key === 'ArrowUp') next = (index + options.length - 1) % options.length;
    else if (key.length === 1 && key !== ' ') {
      const { prefix, time } = search.current;
      const letter = key.toLowerCase();
      const text = event.timeStamp - time < 600 && prefix !== letter ? prefix + letter : letter;
      search.current = { prefix: text, time: event.timeStamp };
      for (let offset = text.length > 1 ? 0 : 1; offset <= options.length; offset++) {
        const candidate = (index + offset) % options.length;
        if (projects[candidate].name.toLowerCase().startsWith(text)) {
          next = candidate;
          break;
        }
      }
    } else return;
    event.preventDefault();
    event.stopPropagation();
    if (next !== undefined) options[next].focus();
  }

  function choose(projectId) {
    if (open) {
      close();
      trigger.current.focus({ preventScroll: true });
    }
    onSelect(projectId);
  }

  return <nav ref={menu} className="lm-project-tabs" aria-label="Projects" data-many={projects.length > 5 || undefined}>
    {collapsible && <button ref={trigger} type="button" className="lm-project-picker"
      aria-label={current ? 'Switch project: ' + current.name : 'Switch project'} title={current?.name ?? 'Switch project'}
      aria-expanded={open} aria-controls={id} onClick={toggle} onKeyDown={event => {
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
          event.preventDefault();
          if (!open) toggle();
        }
      }}>
      <span>{current?.name ?? 'Choose a project'}</span>
      <ControlIcon name={open ? 'expand' : 'collapse'} />
    </button>}
    <div id={id} ref={strip} className="lm-project-strip" onKeyDown={move}>
      {projects.map(({ id, name }) => <button key={id} type="button" title={name} tabIndex={open ? -1 : undefined}
        aria-current={id === selected ? 'page' : undefined} onClick={() => choose(id)}>{name}</button>)}
    </div>
  </nav>;
}
