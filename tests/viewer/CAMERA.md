# Camera debugging

Source-checkout guide for zoom and framing faults in the viewer. The behavior it
checks is stated in [the viewer document](../../docs/VIEWER.md#zoom-and-framing).
Camera math lives in `src/viewer/camera.js` and `src/viewer/fit.js`.
Main canvas callers include `DiagramViewer.jsx`, `SketchCanvas.jsx` and
`EmbeddedExcalidrawEditor.jsx` under `src/viewer/`.

## Run the checks

```sh
node --test tests/viewer/camera.test.js   # deterministic camera math
npm run dev                                # serves the pages below on 127.0.0.1:4180
```

The browser suite opens the camera harness in `legend-popover-browser.test.mjs`.
For manual checks, open each page in a visible tab. The camera page waits
while its tab is hidden and stays `pending` in a background tab. Read `#result` for
`{ "ok": true, ... }` or the exact failure.

- `http://127.0.0.1:4180/tests/viewer/camera-browser.html`: the real viewer and
  official editor with the camera controls, native wheel and Safari gesture
  events, Fit, Readable, card close and replacement of an installed document.
- `http://127.0.0.1:4180/tests/app/view-chain-browser.html`: linked views,
  default framing of each view, canvas offsets after Fit and ancestor scroll,
  and the camera restored by Back.

## Symptoms

| Symptom | Where to look | Check | Expected result |
| --- | --- | --- | --- |
| − / + moves the viewport centre | `zoomAtCenter` | `camera.test.js`; `camera-browser.html` `centreAnchoredSteps` | The centre keeps its scene coordinates. One step is 0.05 (5 percentage points), clamped to 0.1–30. |
| Wheel or pinch zoom drifts away from the pointer | Official Excalidraw anchors native gestures. Map can disturb them through stale canvas offsets (`refreshCanvasOffsets`) or an unintended reinstallation (see the reinstallation row). | `view-chain-browser.html` `allViewsPointerAndOutline`, `ancestorScroll` | Canvas offsets follow the visible canvas. No automated check measures the anchor point of a wheel or pinch gesture; confirm it by hand with a real wheel or trackpad. |
| The zoom percentage is stale | `ZoomButtons` (`onScrollChange`) in `DiagramViewer.jsx` and `SketchCanvas.jsx` | `camera-browser.html` only | `nativeWheelSync`, `nativeTrackpadGestureSync` and `nativeFractionalSync` are `true`; a 1.2345 camera shows `123%`. |
| Contents moves the drawing | `observeCanvasResize` | `project-viewer-browser.jsx` and `reserved-main-browser.test.mjs` | Compare zoom and screen coordinates before and after moving the divider or toggling Contents. The editor scroll changes to compensate for its moving left edge. |
| Fit crops or mis-centres the graph | `fitCamera`, `sceneBounds`, `fitZoomForBounds` | `camera.test.js`; `camera-browser.html` `fitContainsGraph` | Start from 0.94 × the limiting canvas-to-graph ratio, clamped to 0.1–30. Subtract 0.06 for opening or 0.05 for Fit, clamp to 0.1 and center both axes. Recompute from bounds on window resize. A graph too large for 0.1 is cropped. Bounds include route points and painted bound labels. |
| Readable text is too small or framed wrongly | `readableZoomFloor`, `readableFrame` | `camera.test.js`; `camera-browser.html` `readableFloor` | Primary node names are at least 14 CSS pixels and card body text is at least 12.5 CSS pixels (the floor is never below 0.6). When the Fit zoom (0.94 × the limiting ratio) reaches the floor, the whole graph is shown, no larger than 100% unless the floor is higher; a larger graph anchors its top-left corner 24 pixels inside the canvas. |
| The camera resets after a parent re-render, and edit history is gone | Reinstallation: a changed `model`, `scene`, `initialCamera`, `inspectScene` or `resolveSelection` reference, or a changed `sourceDescription` string | No dedicated check; compare these inputs across renders | Unchanged inputs keep the camera. Every reinstallation clears history and frames the graph with Fit, or applies `initialCamera`. |
| A camera action changed the saved scene | Camera updates use `CaptureUpdateAction.NEVER` and emit no scene | `camera-browser.html` `cameraSessionOnly`, `cardClosePreservesCamera` | Scene elements, the input scene and `onSceneChange` calls are unchanged. |

The default opening frame uses the six-point margin. `view-chain-browser.html` reports each
view's start `zoom` beside the Readable `floor`, and a start zoom below the floor
is correct when `wholeVisible` is `true`.
