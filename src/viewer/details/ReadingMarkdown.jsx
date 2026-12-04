import React from 'react';
import { parseReadingMarkdown, parseStoredMarkdown } from '../../contract/readingMarkdown.js';
import { CommonMarkBody, LocalMarkdownBody as CommonMarkOriginal } from './CommonMarkBody.jsx';
import { SourceLink } from './SourceEvidence.jsx';

// Build React children only from the Markdown grammar. HTML tokens are text;
// token attributes never flow through to DOM properties.
function renderTokens(tokens, file, assetUrls) {
  const output = [], stack = [{ children: output }];
  for (const token of tokens) {
    if (token.nesting === 1) {
      stack.push({ token, children: [] });
      continue;
    }
    if (token.nesting === -1) {
      const { token: open, children } = stack.pop();
      const parent = stack.at(-1).children, key = parent.length;
      if (open.hidden) parent.push(<React.Fragment key={key}>{children}</React.Fragment>);
      else if (open.tag === 'a') parent.push(<SourceLink key={key} href={open.attrGet('href')}>{children}</SourceLink>);
      else parent.push(React.createElement(open.tag, { key, ...(open.tag === 'ol' && { start: open.attrGet('start') }) }, children));
      continue;
    }
    const children = stack.at(-1).children, key = children.length;
    switch (token.type) {
      case 'inline': children.push(<React.Fragment key={key}>{renderTokens(token.children, file, assetUrls)}</React.Fragment>); break;
      case 'image': {
        const src = assetUrls?.get(file.images[token.attrGet('src')]);
        children.push(typeof src === 'string' && src.startsWith('blob:')
          ? <img key={key} src={src} alt={token.meta.alt} loading="lazy" /> : token.meta.alt);
        break;
      }
      case 'fence': case 'code_block':
        children.push(<pre key={key} tabIndex={0}><code>{token.content}</code></pre>); break;
      case 'code_inline': children.push(<code key={key}>{token.content}</code>); break;
      case 'hardbreak': children.push(<br key={key} />); break;
      case 'softbreak': children.push(' '); break;
      case 'hr': children.push(<hr key={key} />); break;
      case 'html_block': children.push(<pre key={key}>{token.content}</pre>); break;
      default: children.push(token.content);
    }
  }
  return output;
}

export function ReadingMarkdown({ file, assetUrls }) {
  const parsed = React.useMemo(() => parseStoredMarkdown(file), [file]);
  if (!parsed) return <p role="alert">Unable to render this Markdown. Open its original below.</p>;
  if ('legacyBody' in parsed) return <CommonMarkBody body={parsed.legacyBody} images={file.images} assetUrls={assetUrls} />;
  return <div className="lm-commonmark-body">{renderTokens(parsed.tokens, file, assetUrls)}</div>;
}

// Task metadata has already been separated. Use the same document presentation
// as the Inspector, retaining the original reader for files outside its budget.
export function LocalMarkdownBody({ body, title, id }) {
  const parsed = React.useMemo(() => parseReadingMarkdown(body, undefined, { frontMatter: false }), [body]);
  if (!parsed) return <CommonMarkOriginal body={body} title={title} id={id} />;
  let tokens = parsed.tokens;
  if (tokens[0]?.type === 'heading_open' && tokens[0].tag === 'h1') {
    const inline = tokens[1];
    const visible = inline.children.map(t => t.type === 'image' ? t.meta.alt :
      ['softbreak', 'hardbreak'].includes(t.type) ? ' ' : t.content).join('');
    if ([title, `${id}: ${title}`].some(value => value === inline.content || value === visible)) tokens = tokens.slice(3);
  }
  return <div className="lm-commonmark-body">{renderTokens(tokens, { images: {} })}</div>;
}
