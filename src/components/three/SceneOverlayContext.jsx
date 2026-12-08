import { createContext, useContext, useEffect, useId, useRef, useState } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';

export const SceneOverlayContext = createContext(null);

export function createOverlayStore() {
  const items = new Map();
  const domRefs = new Map();
  const positions = new Map();
  const listeners = new Set();
  let scheduled = false;

  const scheduleNotify = () => {
    if (scheduled) return;
    scheduled = true;
    queueMicrotask(() => {
      scheduled = false;
      for (const fn of listeners) fn();
    });
  };

  return {
    upsert(id, node) {
      items.set(id, node);
      scheduleNotify();
    },
    remove(id) {
      items.delete(id);
      domRefs.delete(id);
      positions.delete(id);
      scheduleNotify();
    },
    setDomRef(id, el) {
      if (el) {
        domRefs.set(id, el);
        const pos = positions.get(id);
        if (pos) {
          el.style.transform = `translate3d(${pos.x.toFixed(1)}px, ${pos.y.toFixed(1)}px, 0) translate(-50%, -50%)`;
          el.style.visibility = pos.visible ? 'visible' : 'hidden';
        }
      } else {
        domRefs.delete(id);
      }
    },
    updatePosition(id, x, y, visible) {
      positions.set(id, { x, y, visible });
      const el = domRefs.get(id);
      if (el) {
        el.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) translate(-50%, -50%)`;
        el.style.visibility = visible ? 'visible' : 'hidden';
      }
    },
    getEntries() {
      return Array.from(items.entries());
    },
    subscribe(fn) {
      listeners.add(fn);
      return () => {
        listeners.delete(fn);
      };
    },
  };
}

/**
 * ReactDOM overlay layer mounted inside RoboScene as a sibling of <Canvas>.
 * Renders projected 3D labels cleanly inside the single ReactDOM root (no secondary createRoot).
 */
export function SceneOverlayLayer({ store }) {
  const [, setTick] = useState(0);

  useEffect(() => {
    if (!store) return undefined;
    return store.subscribe(() => setTick((t) => t + 1));
  }, [store]);

  const entries = store ? store.getEntries() : [];

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 z-10 overflow-hidden"
    >
      {entries.map(([id, node]) => (
        <div
          key={id}
          ref={(el) => store.setDomRef(id, el)}
          className="absolute top-0 left-0 will-change-transform"
          style={{ visibility: 'hidden' }}
        >
          {node}
        </div>
      ))}
    </div>
  );
}

const _worldVec = new THREE.Vector3();

/**
 * Drop-in R3F replacement for Drei's <Html> without secondary ReactDOM roots or direct DOM mutation.
 */
export function SceneLabel3D({ position = [0, 0, 0], children }) {
  const store = useContext(SceneOverlayContext);
  const id = useId();
  const groupRef = useRef(null);

  useEffect(() => {
    if (!store) return undefined;
    store.upsert(id, children);
  }, [store, id, children]);

  useEffect(() => {
    if (!store) return undefined;
    return () => {
      store.remove(id);
    };
  }, [store, id]);

  useFrame(({ camera, size }) => {
    if (!store || !groupRef.current) return;
    groupRef.current.getWorldPosition(_worldVec);
    _worldVec.project(camera);
    const visible = _worldVec.z >= -1 && _worldVec.z <= 1;
    const px = (_worldVec.x * 0.5 + 0.5) * size.width;
    const py = (-_worldVec.y * 0.5 + 0.5) * size.height;
    store.updatePosition(id, px, py, visible);
  });

  return <group ref={groupRef} position={position} />;
}
