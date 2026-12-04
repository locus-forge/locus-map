/** Sample the actual native bitmap and its CSS theme filter, not scene metadata.
 * This catches blank/hidden canvases; it does not approve all diagram pixels. */
export function inspectCanvasPaint(editor, expectedTheme, getStyle = getComputedStyle) {
  if (!['light', 'dark'].includes(expectedTheme)) throw new Error('Expected a native light/dark theme.');
  const canvases = [...(editor?.querySelectorAll('canvas') ?? [])].map(canvas => {
    const rect = canvas.getBoundingClientRect(), style = getStyle(canvas), context = canvas.getContext('2d');
    const samples = [];
    if (context && canvas.width && canvas.height) for (let row = 0; row < 8; row++) for (let column = 0; column < 12; column++) {
      const x = Math.min(canvas.width - 1, Math.floor((column + 0.5) * canvas.width / 12));
      const y = Math.min(canvas.height - 1, Math.floor((row + 0.5) * canvas.height / 8));
      samples.push([...context.getImageData(x, y, 1, 1).data]);
    }
    return { class: canvas.className, static: canvas.classList.contains('static'), width: canvas.width, height: canvas.height,
      rect: { x: rect.x, y: rect.y, width: rect.width, height: rect.height },
      filter: style.filter, display: style.display, visibility: style.visibility, opacity: style.opacity,
      opaqueSamples: samples.filter(pixel => pixel[3] > 0).length,
      nonWhiteSamples: samples.filter(pixel => pixel[3] > 0 && pixel.slice(0, 3).some(value => value < 245)).length,
      firstSample: samples[0] };
  });
  const darkClass = editor?.classList.contains('theme--dark') === true;
  const expectedFilter = expectedTheme === 'dark' ? 'invert(0.93) hue-rotate(180deg)' : 'none';
  const valid = darkClass === (expectedTheme === 'dark') && canvases.some(canvas => canvas.static &&
    canvas.width > 0 && canvas.height > 0 && canvas.rect.width > 0 && canvas.rect.height > 0 &&
    canvas.display !== 'none' && canvas.visibility === 'visible' && Number(canvas.opacity) > 0 &&
    canvas.filter === expectedFilter && canvas.opaqueSamples > 0 && canvas.nonWhiteSamples > 0);
  return { valid, expectedTheme, sampleBased: true, visualGateRequired: true, editorClass: editor?.className,
    themeFilter: editor && getStyle(editor).getPropertyValue('--theme-filter'), canvases };
}
