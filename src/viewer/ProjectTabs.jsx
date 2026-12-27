import React from 'react';

export function ProjectTabs({ projects, selected, onSelect }) {
  if (!projects?.length) return null;
  if (projects.length === 1 && projects[0].id === selected) return <div className="lm-project-single" title={projects[0].name}>{projects[0].name}</div>;
  const current = projects.find(project => project.id === selected);
  return <>
    {projects.length > 3 && <select className="lm-project-picker" aria-label="Switch project" title={current?.name ?? 'Switch project'}
      value={current?.id ?? ''} onChange={event => onSelect(event.target.value)}>
      {!current && <option value="" disabled>Choose a project</option>}
      {projects.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
    </select>}
    {projects.length <= 5 && <nav className="lm-project-tabs" aria-label="Projects">
      <div className="lm-project-strip">
        {projects.map(({ id, name }) => <button key={id} type="button" title={name}
          aria-current={id === selected ? 'page' : undefined} onClick={() => onSelect(id)}>{name}</button>)}
      </div>
    </nav>}
  </>;
}
