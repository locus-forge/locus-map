import React, { useLayoutEffect, useRef } from 'react';

export function ProjectTabs({ projects, selected, onSelect }) {
  const strip = useRef(null);
  useLayoutEffect(() => {
    const current = strip.current?.querySelector('[aria-current]');
    if (current) current.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [selected, projects]);
  if (!projects?.length) return <div className="lm-chain-brand">Locus Map</div>;
  if (projects.length === 1) return <div className="lm-project-single" title={projects[0].name}>{projects[0].name}</div>;
  return <nav className="lm-project-tabs" aria-label="Projects">
    <div className="lm-project-strip" ref={strip}>
      {projects.map(({ id, name }) => <button key={id} type="button" title={name}
        aria-current={id === selected ? 'page' : undefined} onClick={() => onSelect(id)}>{name}</button>)}
    </div>
    <select aria-label="Select project" value={selected} onChange={event => onSelect(event.target.value)}>
      {projects.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
    </select>
  </nav>;
}
