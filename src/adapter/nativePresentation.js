import { presentation } from '@locus-forge/locus-draw/scene';
import { c4RoleConflict } from '../contract/c4Presentation.js';
import { presentationInput } from './drawProjection.js';
export const nativeRoleConflict = c4RoleConflict;
export const {
  roleLegendLabel,
  NATIVE_CARD,
  NATIVE_PALETTE,
  PERSON_CARD,
  NATIVE_SCENE_PRESENTATION,
  EDGE_FONT_SIZE,
  personTextInset,
  glyphParts,
  iconRole,
  nativeTextWidth,
  wrapNativeText,
  matchesNativeText,
} = presentation;
const visualNode = ({ evidence, body, bodyFormat, sources, ...node }) => ({
  ...node,
  invalidRole: c4RoleConflict(node),
});
export const nativeCardBody = (node, ...args) =>
  presentation.nativeCardBody(visualNode(node), ...args);
export const nativeCardDecorations = (node, ...args) =>
  presentation.nativeCardDecorations(visualNode(node), ...args);
export const nativeCardGlyphs = (node, ...args) =>
  presentation.nativeCardGlyphs(visualNode(node), ...args);
export const nativeCardLayout = (node, ...args) =>
  presentation.nativeCardLayout(visualNode(node), ...args);
export const nativeNodeStyle = (node, ...args) =>
  presentation.nativeNodeStyle(visualNode(node), ...args);
export const nativePalette = (node, ...args) =>
  presentation.nativePalette(visualNode(node), ...args);
export const nativePerson = (node, ...args) =>
  presentation.nativePerson(visualNode(node), ...args);
export const nativeShape = (node, ...args) =>
  presentation.nativeShape(visualNode(node), ...args);
export const nativeTypeLabel = (node, ...args) =>
  presentation.nativeTypeLabel(visualNode(node), ...args);
export const nodeGlyph = (node, ...args) =>
  presentation.nodeGlyph(visualNode(node), ...args);
export const personPickerLabel = (node, ...args) =>
  presentation.personPickerLabel(visualNode(node), ...args);
export const resolveNativePresentation = (node, ...args) =>
  presentation.resolveNativePresentation(visualNode(node), ...args);
export const nativeEdgeStyle = (edge, model) =>
  presentation.nativeEdgeStyle(
    edge,
    model ? presentationInput(model) : undefined,
  );
export const nativeLegend = (model, options) =>
  presentation.nativeLegend(presentationInput(model, options), options);
