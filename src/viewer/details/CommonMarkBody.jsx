import React, { useMemo } from 'react';
import { Parser } from 'commonmark';
import { parseCommonMarkBody, commonMarkVisibleText } from '@locus-forge/locus-draw/markdown';
import { isSafeUrl } from '../../contract/index.js';
import { createHeadingIndex, MarkdownDocument } from './MarkdownDocument.jsx';
import { SourceLink } from './SourceEvidence.jsx';

function nodeElement(node, children, key, tight, images, assetUrls) {
  switch (node.type) {
    case 'text': return node.literal;
    case 'softbreak': return ' ';
    case 'linebreak': return <br key={key} />;
    case 'paragraph': return tight ? <React.Fragment key={key}>{children}</React.Fragment> : <p key={key}>{children}</p>;
    case 'heading': return React.createElement('h' + node.level, { key, ...node.target }, children);
    case 'emph': return <em key={key}>{children}</em>;
    case 'strong': return <strong key={key}>{children}</strong>;
    case 'block_quote': return <blockquote key={key}>{children}</blockquote>;
    case 'list': return node.listType === 'ordered' ? <ol key={key} start={node.listStart}>{children}</ol> : <ul key={key}>{children}</ul>;
    case 'item': return <li key={key}>{children}</li>;
    case 'thematic_break': return <hr key={key} />;
    case 'code': return <code key={key}>{node.literal}</code>;
    case 'code_block': return <pre key={key} tabIndex={0} aria-label="Code text"><code>{node.literal}</code></pre>;
    case 'html_inline': return <span key={key}>{node.literal}</span>;
    case 'html_block': return <pre key={key} className="lm-commonmark-html">{node.literal}</pre>;
    case 'link': return <span key={key} title={node.title || undefined}><SourceLink href={node.destination}>{children}</SourceLink></span>;
    case 'image': {
      const alt = commonMarkVisibleText(node.children);
      const packaged = images && Object.hasOwn(images, node.destination) && assetUrls?.get(images[node.destination]);
      const url = images ? (typeof packaged === 'string' && packaged.startsWith('blob:') && packaged)
        : isSafeUrl(node.destination) && node.destination;
      return url
        ? <img key={key} src={url} alt={alt} title={node.title || undefined} loading="lazy" referrerPolicy="no-referrer" />
        : <span key={key}>{alt}</span>;
    }
    default: return <React.Fragment key={key}>{children}</React.Fragment>;
  }
}

function bodyElements(nodes, images, assetUrls, headings) {
  const rendered = new Map(), pending = nodes.map((node, key) => ({ node, key, tight: false, exit: false })).reverse();
  while (pending.length) {
    const frame = pending.pop(), { node, key, tight } = frame;
    if (frame.exit) {
      if (headings && node.type === 'heading') {
        node.target = headings.target(commonMarkVisibleText(node.children), node.level, node.line);
      }
      rendered.set(node, nodeElement(node, node.children.map(child => rendered.get(child)), key, tight, images, assetUrls));
    } else {
      pending.push({ ...frame, exit: true });
      const childTight = node.type === 'list' ? node.listTight : node.type === 'item' && tight;
      for (let index = node.children.length - 1; index >= 0; index -= 1)
        pending.push({ node: node.children[index], key: index, tight: childTight, exit: false });
    }
  }
  return nodes.map(node => rendered.get(node));
}

export function CommonMarkBody({ body, images, assetUrls }) {
  const { nodes, error } = parseCommonMarkBody(body);
  if (error) return <p role="alert">Explanation is unavailable.</p>;
  return <div className="lm-commonmark-body">{bodyElements(nodes, images, assetUrls)}</div>;
}

// Local originals can exceed the 16 KiB model-body limit. Parse the complete
// document once so reference definitions, fences and lists span the whole file.
function documentNodes(text, lineOffset) {
  const walker = new Parser().parse(text).walker();
  const nodes = [], parents = [nodes];
  let step;
  while ((step = walker.next())) {
    const { node, entering } = step;
    if (node.type === 'document') continue;
    if (!entering) { parents.pop(); continue; }
    const { type, literal, level, destination, title, listType, listStart, listTight } = node;
    const child = { type, literal: literal ?? undefined, level, destination, title, listType, listStart, listTight, children: [] };
    if (type === 'heading') child.line = node.sourcepos[0][0] + lineOffset;
    if (!nodes.length && type === 'heading' && level === 1) {
      const [start, end] = node.sourcepos;
      const lines = text.split(/\r\n?|\n/u, end[0]).slice(start[0] - 1);
      const atx = /^ {0,3}#(?:[ \t]+(.*)|$)/u.exec(lines[0]);
      child.sourceHeading = atx ? (atx[1] ?? '').replace(/[ \t]+#+[ \t]*$/u, '').trim() : lines.slice(0, -1).join('\n').trim();
    }
    parents.at(-1).push(child);
    if (node.isContainer) parents.push(child.children);
  }
  return nodes;
}

// The Draw admission check for old bundles drops source positions. Use the
// existing CommonMark document walker for display so positions survive.
export function LocalMarkdownBody({ body, title, id, lineOffset = 0, images, assetUrls }) {
  return useMemo(() => {
    const nodes = documentNodes(body, lineOffset);
    const first = nodes[0];
    if (title && first?.sourceHeading !== undefined &&
      [first.sourceHeading, commonMarkVisibleText(first.children)].some(heading => heading === title || heading === `${id}: ${title}`)) nodes.shift();
    const index = createHeadingIndex();
    const children = bodyElements(nodes, images ?? {}, assetUrls, index);
    return <MarkdownDocument headings={index.headings}>{children}</MarkdownDocument>;
  }, [body, title, id, lineOffset, images, assetUrls]);
}
