import React, { useState } from 'react';
import { parseRelationshipBody } from '../../contract/relationshipBody.js';
import { NoteMarkdownBody } from './ReadingMarkdown.jsx';

function CodeBlock({ block }) {
  const [message, setMessage] = useState('');
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(block.text);
      setMessage('Copied');
    } catch {
      setMessage('Could not copy. Select the command and copy it manually.');
    }
  };
  return <div className="lm-explanation-code">
    {block.language === 'sh' && <div className="lm-command-toolbar"><span>Command</span><button type="button" onClick={copy}>Copy command</button></div>}
    <pre tabIndex={0} aria-label={block.language === 'sh' ? 'Command text' : 'Data structure'}><code>{block.text}</code></pre>
    {message && <p role="status" className="lm-copy-status">{message}</p>}
  </div>;
}

/** Text with `inline code` spans; an unpaired backtick stays literal. */
export function InlineText({ text }) {
  return text.split(/(`[^`\n]+`)/u).map((part, index) => index % 2
    ? <code key={index} className="lm-inline-code">{part.slice(1, -1)}</code>
    : part);
}

/** Blocks of the shared details grammar: paragraphs, headings, lists and fenced blocks. */
export function BodyBlocks({ blocks }) {
  return blocks.map((block, index) => {
    if (block.type === 'heading') return <h3 key={index}><InlineText text={block.text} /></h3>;
    if (block.type === 'list') return <ul key={index}>{block.items.map((item, itemIndex) => <li key={itemIndex}><InlineText text={item} /></li>)}</ul>;
    if (block.type === 'code') return <CodeBlock key={index} block={block} />;
    return <p key={index}><InlineText text={block.text} /></p>;
  });
}

export function RelationshipBody({ body, bodyFormat }) {
  if (body === undefined) return null;
  if (bodyFormat === 'commonmark-v1') return <section className="lm-relationship-body" data-card-section="explanation" aria-label="Relationship explanation"><NoteMarkdownBody body={body} /></section>;
  const { blocks, error } = parseRelationshipBody(body);
  if (error) return <p role="alert">Relationship explanation is unavailable.</p>;
  return <section className="lm-relationship-body" data-card-section="explanation" aria-label="Relationship explanation"><BodyBlocks blocks={blocks} /></section>;
}
