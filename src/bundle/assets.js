import { isPortablePath } from '../contract/index.js';
import { BUNDLE_LIMITS, record, requireBundle, sha256 } from './safety.js';

const assetId = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
const extensions = { 'image/png': /\.png$/i, 'image/jpeg': /\.jpe?g$/i, 'image/webp': /\.webp$/i };
const ascii = (bytes, offset, length) => String.fromCharCode(...bytes.subarray(offset, offset + length));
const uint32 = (bytes, offset, littleEndian = false) => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(offset, littleEndian);

function pngSize(bytes) {
  requireBundle(bytes.length >= 57 && bytes.slice(0, 8).every((n, i) => n === [137, 80, 78, 71, 13, 10, 26, 10][i]),
    'INVALID_ASSET', 'PNG signature is invalid.');
  let offset = 8;
  let dimensions;
  let dataSeen = false;
  let ended = false;
  while (offset + 12 <= bytes.length) {
    const length = uint32(bytes, offset);
    const type = ascii(bytes, offset + 4, 4);
    requireBundle(/^[A-Za-z]{4}$/.test(type) && offset + length + 12 <= bytes.length,
      'INVALID_ASSET', 'PNG chunk is truncated or invalid.');
    // Validate CRCs so corrupt or mislabeled data fails before installing a bundle.
    let crc = 0xffffffff;
    for (let i = offset + 4; i < offset + 8 + length; i++) {
      crc ^= bytes[i];
      for (let bit = 0; bit < 8; bit++) crc = crc >>> 1 ^ (crc & 1 ? 0xedb88320 : 0);
    }
    requireBundle((crc ^ 0xffffffff) >>> 0 === uint32(bytes, offset + 8 + length), 'INVALID_ASSET', 'PNG chunk checksum is invalid.');
    if (!dimensions) {
      requireBundle(type === 'IHDR' && length === 13, 'INVALID_ASSET', 'PNG must begin with its dimension header.');
      dimensions = [uint32(bytes, offset + 8), uint32(bytes, offset + 12)];
      const color = bytes[offset + 17], depth = bytes[offset + 16];
      const depths = { 0: [1, 2, 4, 8, 16], 2: [8, 16], 3: [1, 2, 4, 8], 4: [8, 16], 6: [8, 16] };
      requireBundle(depths[color]?.includes(depth) && bytes[offset + 18] === 0 && bytes[offset + 19] === 0 && bytes[offset + 20] <= 1,
        'INVALID_ASSET', 'PNG encoding header is invalid.');
    } else requireBundle(type !== 'IHDR', 'INVALID_ASSET', 'PNG has duplicate headers.');
    if (type === 'IDAT') dataSeen = true;
    offset += length + 12;
    if (type === 'IEND') {
      requireBundle(length === 0 && dataSeen && offset === bytes.length, 'INVALID_ASSET', 'PNG has an invalid end or trailing data.');
      ended = true;
      break;
    }
  }
  requireBundle(ended, 'INVALID_ASSET', 'PNG image data is incomplete.');
  return dimensions;
}

function jpegSize(bytes) {
  requireBundle(bytes.length >= 12 && bytes[0] === 255 && bytes[1] === 216
    && bytes.at(-2) === 255 && bytes.at(-1) === 217, 'INVALID_ASSET', 'JPEG signature or end marker is invalid.');
  let offset = 2;
  let dimensions;
  while (offset + 3 < bytes.length) {
    requireBundle(bytes[offset++] === 255, 'INVALID_ASSET', 'JPEG marker is invalid.');
    while (bytes[offset] === 255) offset++;
    const marker = bytes[offset++];
    requireBundle(marker !== 0 && marker !== 216 && marker !== 217, 'INVALID_ASSET', 'JPEG header marker is invalid.');
    const length = bytes[offset] * 256 + bytes[offset + 1];
    requireBundle(length >= 2 && offset + length <= bytes.length - 2, 'INVALID_ASSET', 'JPEG segment is truncated.');
    if ([0xc0, 0xc1, 0xc2].includes(marker)) {
      requireBundle(!dimensions && length >= 8 && bytes[offset + 2] === 8, 'INVALID_ASSET', 'Unsupported JPEG frame header.');
      dimensions = [bytes[offset + 5] * 256 + bytes[offset + 6], bytes[offset + 3] * 256 + bytes[offset + 4]];
    }
    if (marker === 0xda) {
      requireBundle(dimensions && length >= 6 && offset + length < bytes.length - 2, 'INVALID_ASSET', 'JPEG scan or dimensions are missing.');
      return dimensions;
    }
    offset += length;
  }
  requireBundle(false, 'INVALID_ASSET', 'JPEG has no supported image scan.');
}

function webpSize(bytes) {
  requireBundle(bytes.length >= 26 && ascii(bytes, 0, 4) === 'RIFF' && ascii(bytes, 8, 4) === 'WEBP'
    && uint32(bytes, 4, true) + 8 === bytes.length, 'INVALID_ASSET', 'WebP container is invalid.');
  let offset = 12;
  let dimensions;
  let imageSeen = false;
  while (offset + 8 <= bytes.length) {
    const type = ascii(bytes, offset, 4), length = uint32(bytes, offset + 4, true), start = offset + 8;
    requireBundle(start + length <= bytes.length, 'INVALID_ASSET', 'WebP chunk is truncated.');
    if (type === 'VP8X') {
      requireBundle(offset === 12 && length === 10 && !(bytes[start] & 2), 'INVALID_ASSET', 'Animated or invalid WebP is unsupported.');
      dimensions = [1 + bytes[start + 4] + bytes[start + 5] * 256 + bytes[start + 6] * 65536,
        1 + bytes[start + 7] + bytes[start + 8] * 256 + bytes[start + 9] * 65536];
    } else if (type === 'VP8 ') {
      requireBundle(!imageSeen && length >= 10 && bytes[start + 3] === 0x9d && bytes[start + 4] === 1 && bytes[start + 5] === 0x2a,
        'INVALID_ASSET', 'WebP lossy frame is invalid.');
      const frame = [(bytes[start + 6] + bytes[start + 7] * 256) & 0x3fff, (bytes[start + 8] + bytes[start + 9] * 256) & 0x3fff];
      requireBundle(!dimensions || frame.every((value, index) => value === dimensions[index]), 'INVALID_ASSET', 'WebP canvas and frame dimensions differ.');
      dimensions = frame;
      imageSeen = true;
    } else if (type === 'VP8L') {
      requireBundle(!imageSeen && length >= 5 && bytes[start] === 0x2f && (bytes[start + 4] >> 5) === 0,
        'INVALID_ASSET', 'WebP lossless frame is invalid.');
      const frame = [1 + bytes[start + 1] + (bytes[start + 2] & 0x3f) * 256,
        1 + (bytes[start + 2] >> 6) + bytes[start + 3] * 4 + (bytes[start + 4] & 15) * 1024];
      requireBundle(!dimensions || frame.every((value, index) => value === dimensions[index]), 'INVALID_ASSET', 'WebP canvas and frame dimensions differ.');
      dimensions = frame;
      imageSeen = true;
    } else requireBundle(['ALPH', 'ICCP', 'EXIF', 'XMP '].includes(type), 'INVALID_ASSET', 'Unsupported WebP chunk.');
    offset = start + length + (length % 2);
  }
  requireBundle(offset === bytes.length && dimensions && imageSeen, 'INVALID_ASSET', 'WebP image data is incomplete.');
  return dimensions;
}

export function inspectImage(bytes, mimeType) {
  requireBundle(bytes instanceof Uint8Array && bytes.byteLength > 0 && bytes.byteLength <= BUNDLE_LIMITS.assetBytes,
    'INVALID_ASSET', 'Asset bytes are missing or exceed the size limit.');
  requireBundle(typeof mimeType === 'string' && Object.hasOwn(extensions, mimeType),
    'INVALID_ASSET', 'Only PNG, JPEG, and WebP assets are supported.');
  const [width, height] = ({ 'image/png': pngSize, 'image/jpeg': jpegSize, 'image/webp': webpSize })[mimeType](bytes);
  requireBundle(width > 0 && height > 0 && width <= BUNDLE_LIMITS.imageDimension && height <= BUNDLE_LIMITS.imageDimension
    && width * height <= BUNDLE_LIMITS.imagePixels, 'LIMIT_EXCEEDED', 'Image dimensions exceed the decoded-image limit.');
  return { width, height };
}

export async function validateAssets(model, supplied) {
  const source = supplied instanceof Map ? new Map(supplied) : new Map(Object.entries(record(supplied ?? {}, 'Asset bytes')));
  const catalog = model.assets;
  const keys = Object.keys(catalog).sort();
  requireBundle(source.size === keys.length && keys.length <= BUNDLE_LIMITS.assets
    && [...source.keys()].every(key => typeof key === 'string' && Object.hasOwn(catalog, key)),
    'ASSET_SET_MISMATCH', 'Bundle assets must match the model asset catalog exactly.');
  const paths = new Set();
  const validated = new Map();
  let total = 0;
  let totalPixels = 0;
  // Snapshot and inspect every buffer before yielding to asynchronous hashing.
  for (const key of keys) {
    const metadata = catalog[key];
    requireBundle(assetId.test(key) && !['__proto__', 'prototype', 'constructor'].includes(key)
      && isPortablePath(metadata.path, { asset: true }) && extensions[metadata.mimeType]?.test(metadata.path),
      'INVALID_ASSET', 'Asset key, relative path, or MIME type is unsafe.');
    const portablePath = metadata.path.normalize('NFC').toLowerCase();
    requireBundle(!paths.has(portablePath), 'DUPLICATE_ASSET', 'Asset paths must be unique across portable filesystems.');
    paths.add(portablePath);
    const value = source.get(key);
    const inputBytes = value instanceof Uint8Array ? value : record(value, `Asset ${key}`).bytes;
    requireBundle(inputBytes instanceof Uint8Array && inputBytes.byteLength <= BUNDLE_LIMITS.assetBytes,
      'INVALID_ASSET', 'Provide each asset as Uint8Array bytes.');
    const bytes = new Uint8Array(inputBytes); // Snapshot caller-owned buffers before any await.
    total += bytes.length;
    requireBundle(total <= BUNDLE_LIMITS.totalAssetBytes, 'LIMIT_EXCEEDED', 'Total asset bytes exceed the bundle limit.');
    const dimensions = inspectImage(bytes, metadata.mimeType);
    totalPixels += dimensions.width * dimensions.height;
    requireBundle(totalPixels <= BUNDLE_LIMITS.totalImagePixels, 'LIMIT_EXCEEDED', 'Total decoded image pixels exceed the bundle limit.');
    validated.set(key, { bytes, path: metadata.path, mimeType: metadata.mimeType, ...dimensions });
  }
  for (const [key, asset] of validated) {
    const metadata = catalog[key];
    const { bytes } = asset;
    const hash = await sha256(bytes);
    requireBundle((metadata.byteLength === undefined || metadata.byteLength === bytes.length)
      && (metadata.width === undefined || metadata.width === asset.width)
      && (metadata.height === undefined || metadata.height === asset.height)
      && (metadata.contentHash === undefined || metadata.contentHash === hash),
    'ASSET_METADATA_MISMATCH', 'Asset bytes do not match their declared size, dimensions, or content hash.');
    asset.sha256 = hash;
  }
  return validated;
}
