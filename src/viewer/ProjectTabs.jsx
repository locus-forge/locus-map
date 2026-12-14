import React, { useLayoutEffect, useRef } from 'react';

export function ProjectTabs({ projects, selected, onSelect }) {
  const strip = useRef(null);
  useLayoutEffect(() => {
    const element = strip.current;
    const current = element?.querySelector('[aria-current]');
    if (!current) return;
    const reveal = () => current.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    reveal();
    const resize = new ResizeObserver(reveal);
    resize.observe(element);
    return () => resize.disconnect();
  }, [selected, projects]);
  if (!projects?.length) return null;
  if (projects.length === 1 && projects[0].id === selected) return <div className="lm-project-single" title={projects[0].name}>{projects[0].name}</div>;
  return <nav className="lm-project-tabs" aria-label="Projects">
    <div className="lm-project-strip" ref={strip}>
      {projects.map(({ id, name }) => <button key={id} type="button" title={name}
        aria-current={id === selected ? 'page' : undefined} onClick={() => onSelect(id)}>{name}</button>)}
    </div>
  </nav>;
}
