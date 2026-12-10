import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RotateCcw } from 'lucide-react';
import type { PlanPreview } from '../../api/types';
import { blockColor } from '../../lib/palette';
import { Button } from '../../components/ui';

export interface HighlightLayer {
  cells: { x: number; y: number; z: number }[];
  color: string;
  opacity?: number;
}

/**
 * Live voxel preview. The gateway sends a *structural* approximation (per-section boxes / sampled op
 * extents — see gateway/src/dsl/preview.ts), so we render one instanced cube per cell, coloured by
 * palette key. This is a preview, not the authoritative world state.
 */
export function Preview3D({
  preview,
  className,
  highlights,
}: {
  preview: PlanPreview | null;
  className?: string;
  highlights?: HighlightLayer[];
}): JSX.Element {
  const mountRef = useRef<HTMLDivElement>(null);
  const stateRef = useRef<{ renderer: THREE.WebGLRenderer; scene: THREE.Scene; camera: THREE.PerspectiveCamera; controls: OrbitControls; group: THREE.Group } | null>(null);
  const [wireframe, setWireframe] = useState(false);

  // --- scene bootstrap (once) ------------------------------------------------
  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;
    const scene = new THREE.Scene();
    scene.background = null;

    const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 2000);
    camera.position.set(34, 28, 34);

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    mount.appendChild(renderer.domElement);
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.borderRadius = '14px';

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.minDistance = 6;
    controls.maxDistance = 400;

    scene.add(new THREE.HemisphereLight(0xffffff, 0x222233, 1.05));
    const dir = new THREE.DirectionalLight(0xffffff, 1.1);
    dir.position.set(40, 80, 30);
    scene.add(dir);
    const fill = new THREE.DirectionalLight(0x8899ff, 0.4);
    fill.position.set(-40, 20, -30);
    scene.add(fill);

    const group = new THREE.Group();
    scene.add(group);

    const grid = new THREE.GridHelper(64, 64, 0x334155, 0x1e293b);
    (grid.material as THREE.Material).transparent = true;
    (grid.material as THREE.Material).opacity = 0.5;
    group.add(grid);

    let raf = 0;
    const animate = () => {
      raf = requestAnimationFrame(animate);
      controls.update();
      renderer.render(scene, camera);
    };
    animate();

    const resize = () => {
      const w = mount.clientWidth || 1;
      const h = mount.clientHeight || 1;
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(mount);

    stateRef.current = { renderer, scene, camera, controls, group };
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      controls.dispose();
      renderer.dispose();
      mount.removeChild(renderer.domElement);
      stateRef.current = null;
    };
  }, []);

  // --- (re)build voxels when the preview changes -----------------------------
  useEffect(() => {
    const st = stateRef.current;
    if (!st) return;
    // clear previous content except the grid
    for (const child of [...st.group.children]) {
      if (child.type !== 'GridHelper') {
        st.group.remove(child);
        disposeTree(child);
      }
    }
    if (!preview || preview.cells.length === 0) return;

    const total = preview.cells.length;
    const geo = new THREE.BoxGeometry(0.96, 0.96, 0.96);
    const mat = new THREE.MeshStandardMaterial({ roughness: 0.85, metalness: 0.05, wireframe, vertexColors: false });
    const mesh = new THREE.InstancedMesh(geo, mat, total);
    mesh.instanceMatrix.setUsage(THREE.StaticDrawUsage);

    const matrix = new THREE.Matrix4();
    const color = new THREE.Color();
    const byKey = new Map(preview.palette.map((p) => [p.id, p.block] as const));
    const colorKeyCache = new Map<string, THREE.Color>();

    for (let i = 0; i < total; i++) {
      const cell = preview.cells[i]!;
      matrix.makeTranslation(cell.x, cell.y, cell.z);
      mesh.setMatrixAt(i, matrix);
      const key = cell.key;
      let c = colorKeyCache.get(key);
      if (!c) {
        c = new THREE.Color(blockColor(byKey.get(key) ?? key));
        colorKeyCache.set(key, c);
      }
      color.copy(c).convertSRGBToLinear();
      mesh.setColorAt(i, color);
    }
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    st.group.add(mesh);

    // optional diff overlays (added / removed cells)
    for (const layer of highlights ?? []) {
      if (!layer.cells.length) continue;
      const lgeo = new THREE.BoxGeometry(1.02, 1.02, 1.02);
      const lmat = new THREE.MeshStandardMaterial({
        color: new THREE.Color(layer.color),
        transparent: true,
        opacity: layer.opacity ?? 0.55,
        depthWrite: false,
        emissive: new THREE.Color(layer.color),
        emissiveIntensity: 0.35,
      });
      const lmesh = new THREE.InstancedMesh(lgeo, lmat, layer.cells.length);
      const m2 = new THREE.Matrix4();
      for (let i = 0; i < layer.cells.length; i++) {
        const c = layer.cells[i]!;
        m2.makeTranslation(c.x, c.y, c.z);
        lmesh.setMatrixAt(i, m2);
      }
      lmesh.instanceMatrix.needsUpdate = true;
      st.group.add(lmesh);
    }

    // frame the build: centre the group on the bounds centre
    const b = preview.bounds;
    const cx = (b.min.x + b.max.x) / 2;
    const cy = (b.min.y + b.max.y) / 2;
    const cz = (b.min.z + b.max.z) / 2;
    st.group.position.set(-cx, -cy, -cz);
    const span = Math.max(b.max.x - b.min.x, b.max.y - b.min.y, b.max.z - b.min.z, 8);
    st.camera.position.set(span * 1.1, span * 0.9, span * 1.1);
    st.controls.target.set(0, 0, 0);
    st.controls.update();
    return () => {
      st.group.remove(mesh);
      disposeTree(mesh);
    };
  }, [preview, wireframe, highlights]);

  const stats = useMemo(() => {
    if (!preview) return null;
    return { cells: preview.cells.length, sampled: preview.sampled, sections: preview.sections.length };
  }, [preview]);

  return (
    <div className={className}>
      <div className="relative h-full w-full overflow-hidden rounded-2xl border border-line bg-bg-muted/40">
        <div ref={mountRef} className="h-full w-full" />
        {!preview && (
          <div className="pointer-events-none absolute inset-0 grid place-items-center text-center text-xs text-content-muted">
            <div>
              <p className="font-medium">No preview yet</p>
              <p className="mt-1">Submit a build to see the voxel model appear here.</p>
            </div>
          </div>
        )}
        <div className="absolute left-3 top-3 flex flex-wrap gap-1.5">
          <Button variant="ghost" size="sm" onClick={() => setWireframe((w) => !w)} aria-pressed={wireframe}>
            {wireframe ? 'Solid' : 'Wireframe'}
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              const st = stateRef.current;
              if (!st) return;
              st.camera.position.set(34, 28, 34);
              st.controls.target.set(0, 0, 0);
              st.controls.update();
            }}
            aria-label="Reset view"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </Button>
        </div>
        {stats && (
          <div className="absolute bottom-3 left-3 rounded-lg border border-line bg-bg-base/70 px-2.5 py-1 text-[11px] text-content-muted backdrop-blur">
            {stats.cells.toLocaleString()} cells{stats.sampled ? ' (sampled)' : ''} · {stats.sections} sections
          </div>
        )}
      </div>
      {preview && preview.palette.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-2">
          {preview.palette.map((p) => (
            <span key={p.id} className="inline-flex items-center gap-1.5 rounded-full border border-line px-2 py-0.5 text-[11px] text-content-muted">
              <span className="h-2.5 w-2.5 rounded-sm" style={{ background: blockColor(p.block) }} />
              {p.id}
              <span className="opacity-60">{p.block.replace(/^minecraft:/, '')}</span>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

function disposeTree(obj: THREE.Object3D): void {
  obj.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (mesh.geometry) mesh.geometry.dispose();
    const mat = mesh.material as THREE.Material | THREE.Material[] | undefined;
    if (Array.isArray(mat)) mat.forEach((m) => m.dispose());
    else mat?.dispose();
  });
}
