import React from 'react';
import homeIcon from './locus-map-home.svg?no-inline';

export function ViewerHeader({ children }) {
  return <header className="lm-chain-header">
    <a className="lm-workspace-home" href="/" aria-label="Locus Map home" title="Locus Map home">
      <img src={homeIcon} width={22} height={22} alt="" />
    </a>
    {children}
  </header>;
}
