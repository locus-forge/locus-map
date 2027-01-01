import { presentation } from '@locus-forge/locus-draw/scene';
import { isModernProfile } from '@locus-forge/locus-draw/source';
import { ARCHIMATE_PROFILE } from '../contract/archimateNotation.js';
import { c4RoleConflict } from '../contract/c4Presentation.js';
import { isDiagramPresentationProfile } from '../contract/diagramPresentation.js';
import { presentationInput } from './drawProjection.js';
import { SEQUENCE_CALL_COLOR, SEQUENCE_RETURN_COLOR } from './sequenceNotation.js';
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
export const nativeEdgeStyle = (edge, model) => {
  const style = presentation.nativeEdgeStyle(
    edge,
    model ? presentationInput(model) : undefined,
  );
  if (model?.layout?.family === 'sequence' && model.presentationProfile !== ARCHIMATE_PROFILE) {
    const messageKind = edge?.messageKind ?? 'call';
    if (isDiagramPresentationProfile(model.presentationProfile)) {
      return {
        ...style,
        ...(messageKind === 'return' ? { strokeStyle: 'dashed' } : {}),
        ...(!isModernProfile(model.presentationProfile) ? { endArrowhead: 'arrow' } : {}),
      };
    }
    return {
      ...style,
      strokeColor: messageKind === 'return' ? SEQUENCE_RETURN_COLOR : SEQUENCE_CALL_COLOR,
      ...(messageKind === 'return' ? { strokeStyle: 'dashed' } : {}),
      endArrowhead: 'arrow',
    };
  }
  return style;
};
export const nativeLegend = (model, options) =>
  presentation.nativeLegend(presentationInput(model, options), options);
