import { sceneCoordsToViewportCoords } from '@excalidraw/excalidraw';
import { drilldownAnchor, placeDrilldownButton, placeTargetTooltip } from './geometry.js';
import { semanticElementId } from '../adapter/identity.js';
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { highlightPrimitives, pathPrimitives, paintHighlights } from './highlight.js';

export function HighlightOverlay({ api, indexes, focus, path, stageRef }) {
  const canvasRef = useRef(null);
  useEffect(() => {
    const canvas = canvasRef.current, stage = stageRef.current;
    if (!canvas || !stage || !api) return;
    let frame;
    const draw = () => {
      frame = undefined;
      const bounds = stage.getBoundingClientRect(), ratio = window.devicePixelRatio || 1;
      canvas.width = Math.round(bounds.width * ratio); canvas.height = Math.round(bounds.height * ratio);
      const context = canvas.getContext('2d');
      const elements = api.getSceneElements();
      const primitives = path ? pathPrimitives(elements, path) : highlightPrimitives(elements, indexes, focus);
      if (context) paintHighlights(context, primitives, api.getAppState(), bounds, ratio);
    };
    const schedule = () => { if (frame === undefined) frame = requestAnimationFrame(draw); };
    const unsubscribe = api.onChange(schedule);
    const resize = new ResizeObserver(schedule); resize.observe(stage);
    window.addEventListener('resize', schedule); window.addEventListener('scroll', schedule, true);
    schedule();
    return () => { unsubscribe(); resize.disconnect(); cancelAnimationFrame(frame); window.removeEventListener('resize', schedule); window.removeEventListener('scroll', schedule, true); };
  }, [api, indexes, focus, path, stageRef]);
  return <canvas ref={canvasRef} className={`lm-highlights${path ? ' lm-path-highlights' : ''}`} aria-hidden="true" />;
}

function TargetTooltip({id,target,point,size,stage}) {
  const ref=useRef(null),[height,setHeight]=useState(0);
  const width=Math.min(280,stage.width-16);
  useLayoutEffect(()=>{setHeight(ref.current.getBoundingClientRect().height);},[width,target]);
  const position=placeTargetTooltip(point,size,{width,height},stage);
  return <div ref={ref} role="tooltip" id={id} style={{...position,width,maxHeight:stage.height-16}}><small>Destination diagram</small><strong>{target.title}</strong>{target.question && <span>{target.question}</span>}{target.diagnostic && <span>{target.diagnostic}</span>}</div>;
}

export function DrilldownOverlay({ api, stageRef, targets, onOpenDetails }) {
  const [positions, setPositions] = useState([]);
  const [active,setActive]=useState(null);
  useEffect(() => {
    if (!api || !stageRef.current || !targets?.size || typeof onOpenDetails !== 'function') { setPositions([]); return; }
    let frame;
    const draw = () => {
      frame = undefined;
      const stage = stageRef.current.getBoundingClientRect(), state = api.getAppState();
      const byId = new Map(api.getSceneElements().map(element => [element.id, element]));
      setPositions([...targets].flatMap(([id, target]) => {
        const anchor = drilldownAnchor(byId, id, state.zoom.value);
        if (!anchor) return [];
        const shape=byId.get(semanticElementId('node',id));
        const miniature=shape && Math.min(shape.width,shape.height)*state.zoom.value<100;
        const size=miniature?22:28;
        const anchors=shape?[anchor,drilldownAnchor(byId,id,state.zoom.value,{side:'left'})]:[anchor];
        const points=anchors.map(value=>{const point=sceneCoordsToViewportCoords(value,state);return {x:point.x-stage.left,y:point.y-stage.top};});
        const position=placeDrilldownButton(points,size,stage);
        return position?[{id,target,...position,size,stage:{width:stage.width,height:stage.height}}]:[];
      }));
    };
    const schedule = () => { if (frame === undefined) frame = requestAnimationFrame(draw); };
    const stop = api.onChange(schedule), resize = new ResizeObserver(schedule);
    resize.observe(stageRef.current); window.addEventListener('scroll', schedule, true); schedule();
    return () => { stop(); resize.disconnect(); cancelAnimationFrame(frame); window.removeEventListener('scroll', schedule, true); };
  }, [api, stageRef, targets, onOpenDetails]);
  return <div className="lm-drilldowns">{positions.map(({id,target,x,y,size,stage}) => <div key={id} className="lm-drilldown" style={{left:x,top:y}}
    onPointerEnter={()=>setActive(id)} onPointerLeave={()=>setActive(null)} onFocusCapture={()=>setActive(id)} onBlurCapture={()=>setActive(null)}>
    <button style={{width:size,height:size}} type="button" aria-label={`Open diagram: ${target.title}`} aria-describedby={active===id?`lm-target-${id}`:undefined} aria-disabled={target.disabled || undefined} onClick={() => { if (!target.disabled) onOpenDetails(target.destination ?? target.viewId); }}>↘</button>
    {active===id && <TargetTooltip id={`lm-target-${id}`} target={target} point={{x,y}} size={size} stage={stage}/>}
  </div>)}</div>;
}
