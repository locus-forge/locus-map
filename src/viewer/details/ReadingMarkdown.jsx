import React from 'react';
import katex from 'katex';
import { isSafeUrl } from '../../contract/safety.js';
import { parseNoteMarkdown, parseReadingMarkdown, parseStoredMarkdown } from '../../contract/readingMarkdown.js';
import { CommonMarkBody, LocalMarkdownBody as CommonMarkOriginal } from './CommonMarkBody.jsx';
import { SourceLink } from './SourceEvidence.jsx';

function MathFormula({ source, displayMode }) {
  const Element = displayMode ? 'div' : 'span';
  const props = displayMode ? { className: 'lm-math-block', tabIndex: 0 } : {};
  try {
    const html = katex.renderToString(source, { displayMode, trust: false, maxSize: 100 });
    return <Element {...props} dangerouslySetInnerHTML={{ __html: html }} />;
  } catch {
    return <Element {...props}><code>{source}</code></Element>;
  }
}

function tableCellAlign(token) {
  const match = /^text-align:(left|center|right)$/u.exec(token.attrGet('style') ?? '');
  return match ? match[1] : undefined;
}

// Build React children only from the Markdown grammar. HTML tokens are text;
// selected token attributes go through the image or link policy.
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
      else if (open.tag === 'a') {
        const link = <SourceLink key={key} href={open.attrGet('href')}>{children}</SourceLink>;
        parent.push(file ? link : <span key={key} title={open.attrGet('title') || undefined}>{link}</span>);
      }
      else if (open.tag === 'table') {
        parent.push(<div key={key} className="lm-table-scroll" tabIndex={0}><table>{children}</table></div>);
      }
      else {
        const props = { key };
        if (open.tag === 'ol') props.start = open.attrGet('start');
        if (open.tag === 'th' || open.tag === 'td') {
          const textAlign = tableCellAlign(open);
          if (textAlign) props.style = { textAlign };
        }
        parent.push(React.createElement(open.tag, props, children));
      }
      continue;
    }
    const children = stack.at(-1).children, key = children.length;
    switch (token.type) {
      case 'inline': children.push(<React.Fragment key={key}>{renderTokens(token.children, file, assetUrls)}</React.Fragment>); break;
      case 'image': {
        const destination = token.attrGet('src');
        const packaged = file && assetUrls?.get(file.images?.[destination]);
        const src = file ? typeof packaged === 'string' && packaged.startsWith('blob:') && packaged
          : isSafeUrl(destination) && destination;
        children.push(src ? <img key={key} src={src} alt={token.meta.alt} loading="lazy"
          {...(!file && { title: token.attrGet('title') || undefined, referrerPolicy: 'no-referrer' })} /> : token.meta.alt);
        break;
      }
      case 'math_inline': case 'math_block':
        children.push(<MathFormula key={key} source={token.content} displayMode={token.type === 'math_block'} />); break;
      case 'fence': case 'code_block':
        children.push(<pre key={key} tabIndex={0} aria-label={file ? undefined : 'Code text'}><code>{token.content}</code></pre>); break;
      case 'code_inline': children.push(<code key={key}>{token.content}</code>); break;
      case 'hardbreak': children.push(<br key={key} />); break;
      case 'softbreak': children.push(' '); break;
      case 'hr': children.push(<hr key={key} />); break;
      case 'html_block': children.push(<pre key={key} className={file ? undefined : 'lm-commonmark-html'}>{token.content}</pre>); break;
      default: children.push(token.content);
    }
  }
  return output;
}

export function NoteMarkdownBody({ body }) {
  const parsed = React.useMemo(() => parseNoteMarkdown(body), [body]);
  if (!parsed || (!parsed.hasMath && !parsed.hasTable)) return <CommonMarkBody body={body} />;
  return <div className="lm-commonmark-body">{renderTokens(parsed.tokens)}</div>;
}

export function ReadingMarkdown({ file, assetUrls }) {
  const parsed = React.useMemo(() => file.kind === 'original'
    ? parseReadingMarkdown(file.text, { math: true }) : parseStoredMarkdown(file, { math: true }), [file]);
  if (!parsed) return <p role="alert">Unable to render this Markdown. Open its original below.</p>;
  if ('legacyBody' in parsed) return <CommonMarkBody body={parsed.legacyBody} images={file.images} assetUrls={assetUrls} />;
  return <div className="lm-commonmark-body">{renderTokens(parsed.tokens, file, assetUrls)}</div>;
}

// Task metadata has already been separated. Use the same document presentation
// as the Inspector, retaining the original reader for files outside its budget.
export function LocalMarkdownBody({ body, title, id }) {
  const parsed = React.useMemo(() => parseReadingMarkdown(body, { frontMatter: false, math: true }), [body]);
  if (!parsed) return <CommonMarkOriginal body={body} title={title} id={id} />;
  let tokens = parsed.tokens;
  if (tokens[0]?.type === 'heading_open' && tokens[0].tag === 'h1') {
    const inline = tokens[1];
    const visible = inline.children.map(token => {
      if (token.type === 'image') return token.meta.alt;
      if (token.type === 'softbreak' || token.type === 'hardbreak') return ' ';
      if (token.type === 'math_inline') return token.markup === '$' ? '$' + token.content + '$' : '(' + token.content + ')';
      return token.content;
    }).join('');
    if ([title, `${id}: ${title}`].some(value => value === inline.content || value === visible)) tokens = tokens.slice(3);
  }
  return <div className="lm-commonmark-body">{renderTokens(tokens, { images: {} })}</div>;
}
