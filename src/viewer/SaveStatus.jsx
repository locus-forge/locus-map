import React from 'react';
import { ControlIcon } from './ControlIcon.jsx';

export function SaveStatus({ message, dirty }) {
  if (!message) return null;
  return <span className="lm-save-status" role="status" title={message} data-dirty={dirty || undefined}>
    <ControlIcon name="info" />
    <span>{message}</span>
  </span>;
}
