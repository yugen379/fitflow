/**
 * A three.js <Canvas> that survives losing its graphics.
 *
 * iOS takes WebGL contexts back when memory is short, sometimes while the
 * scene is still being prepared. three then reads a shader log that is null
 * and throws (seen on the Steps page in the iPhone walk of 2027-01-01). Here
 * the log check is off and a lost canvas is replaced by its flat drawing.
 * The loss can also come between two calls, before its event: createShader then
 * gives null and three throws from inside the frame. So each frame is guarded.
 */
import React, { useState } from 'react';
import { Canvas, type CanvasProps } from '@react-three/fiber';
import { useCanvasKey } from '../layout/DockTabs';

export const SafeCanvas: React.FC<CanvasProps & { fallbackView: React.ReactNode }> = ({
  fallbackView,
  onCreated,
  ...props
}) => {
  // Fresh canvas after a kept-alive tab returns (see useCanvasKey). The loss is
  // remembered per canvas, so the next one gets its own chance.
  const canvasKey = useCanvasKey();
  const [lostKey, setLostKey] = useState<unknown>(null);
  if (lostKey === canvasKey) return <>{fallbackView}</>;

  return (
    <Canvas
      {...props}
      key={canvasKey}
      onCreated={(state) => {
        const { gl } = state;
        gl.debug.checkShaderErrors = false;
        const lost = () => {
          // fiber also drops the context of a canvas it has removed.
          if (gl.domElement.isConnected) setLostKey(canvasKey);
        };
        gl.domElement.addEventListener('webglcontextlost', lost, { once: true });
        const ctx = gl.getContext();
        const gone = () => ctx.isContextLost() || !ctx.createShader(ctx.VERTEX_SHADER);
        const draw = gl.render.bind(gl);
        gl.render = (scene, camera) => {
          if (ctx.isContextLost()) return lost();
          try {
            draw(scene, camera);
          } catch (error) {
            if (!gone()) throw error; // a real mistake stays visible
            lost();
          }
        };
        if (ctx.isContextLost()) lost();
        onCreated?.(state);
      }}
    />
  );
};
