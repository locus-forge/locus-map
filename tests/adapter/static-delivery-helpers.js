import { isGuideElement } from '../../src/adapter/presentation.js';
import { STATIC_EXPORT } from '../../src/adapter/staticDelivery.js';
import { staticExportGeometry } from '../../src/authoring/staticExport.js';

export function withoutGuide(model, scene) {
  const result = structuredClone(scene);
  result.elements = result.elements.filter(element => !isGuideElement(model, element));
  return result;
}

// Pure conversion double for composition tests. Official conversion is covered by browser builds.
export function convertElements(skeleton) {
  return skeleton.map(source => {
    const pointXs = source.points?.map(point => point[0]) ?? [];
    const pointYs = source.points?.map(point => point[1]) ?? [];
    const textWidth = source.type === 'text'
      ? Math.max(...source.text.split('\n').map(line => [...line].length), 1) * source.fontSize * 0.62
      : undefined;
    return {
      angle: 0,
      width: source.width ?? (pointXs.length ? Math.max(...pointXs) - Math.min(...pointXs) : textWidth ?? 0),
      height: source.height ?? (pointYs.length ? Math.max(...pointYs) - Math.min(...pointYs) : source.type === 'text' ? source.text.split('\n').length * source.fontSize * 1.25 : 0),
      version: 1,
      versionNonce: 1,
      updated: 1,
      isDeleted: false,
      boundElements: null,
      groupIds: [],
      frameId: null,
      roundness: null,
      link: null,
      locked: false,
      containerId: null,
      startBinding: null,
      endBinding: null,
      ...source,
    };
  });
}

export function pngFixture(width = 1600, height = 1000) {
  const bytes = Buffer.alloc(24);
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]).copy(bytes);
  bytes.writeUInt32BE(13, 8);
  bytes.write('IHDR', 12, 'ascii');
  bytes.writeUInt32BE(width, 16);
  bytes.writeUInt32BE(height, 20);
  return bytes;
}

export function pngFixtureForScene(scene) {
  const geometry = staticExportGeometry(scene.elements, STATIC_EXPORT);
  return pngFixture(geometry.widthPx, geometry.heightPx);
}
