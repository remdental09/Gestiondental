"use client";
import { useEffect, useRef, useState } from "react";
import { RotateCcw, X } from "lucide-react";

type Props = { url: string; format: string; name: string; onClose: () => void };
const BUTTON = "inline-flex min-h-10 items-center justify-center gap-1 rounded-lg border border-[#d8cec6] bg-white px-3 text-sm font-semibold text-[#594775]";

/** Visor 3D de mallas (STL, PLY y OBJ): gira con un dedo o el mouse, acerca con pellizco o rueda, desplaza con dos dedos o clic derecho. */
export function CadViewer({ url, format, name, onClose }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const reset = useRef<() => void>(() => undefined);
  const wire = useRef<(on: boolean) => void>(() => undefined);
  const [state, setState] = useState<"cargando" | "listo" | "error">("cargando");
  const [wireframe, setWireframe] = useState(false);

  useEffect(() => {
    const element = host.current;
    if (!element) return;
    let disposed = false, cleanup = () => undefined as void;
    (async () => {
      try {
        const THREE = await import("three");
        const { OrbitControls } = await import("three/addons/controls/OrbitControls.js");
        const response = await fetch(url);
        if (!response.ok) throw new Error("descarga");
        const buffer = await response.arrayBuffer();
        if (disposed) return;
        let object: import("three").Object3D;
        if (format === "obj") {
          const { OBJLoader } = await import("three/addons/loaders/OBJLoader.js");
          object = new OBJLoader().parse(new TextDecoder().decode(buffer));
        } else {
          const geometry = format === "ply"
            ? new (await import("three/addons/loaders/PLYLoader.js")).PLYLoader().parse(buffer)
            : new (await import("three/addons/loaders/STLLoader.js")).STLLoader().parse(buffer);
          if (!geometry.getAttribute("normal")) geometry.computeVertexNormals();
          object = new THREE.Mesh(geometry);
        }
        const materials: import("three").MeshStandardMaterial[] = [];
        object.traverse(child => {
          const mesh = child as import("three").Mesh;
          if (!mesh.isMesh) return;
          const material = new THREE.MeshStandardMaterial({ color: mesh.geometry.getAttribute("color") ? 0xffffff : 0xe6dccf, vertexColors: !!mesh.geometry.getAttribute("color"), roughness: 0.55, metalness: 0.05, side: THREE.DoubleSide });
          mesh.material = material; materials.push(material);
        });
        if (!materials.length) throw new Error("vacío");
        const box = new THREE.Box3().setFromObject(object), center = box.getCenter(new THREE.Vector3()), size = box.getSize(new THREE.Vector3());
        object.position.sub(center);
        const radius = Math.max(size.x, size.y, size.z) / 2 || 1;
        const scene = new THREE.Scene();
        scene.add(object);
        const camera = new THREE.PerspectiveCamera(40, 1, radius / 100, radius * 100);
        const home = () => { camera.position.set(0, 0, radius * 3.2); controls.target.set(0, 0, 0); controls.update(); };
        const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
        renderer.domElement.style.cssText = "display:block;width:100%;height:100%;touch-action:none";
        element.appendChild(renderer.domElement);
        const controls = new OrbitControls(camera, renderer.domElement);
        scene.add(new THREE.HemisphereLight(0xffffff, 0x8a8aa0, 1.1));
        const lamp = new THREE.DirectionalLight(0xffffff, 1.6);
        camera.add(lamp); lamp.position.set(1, 1.5, 2); scene.add(camera);
        const draw = () => renderer.render(scene, camera);
        const fit = () => {
          const { clientWidth: width, clientHeight: height } = element;
          if (!width || !height) return;
          renderer.setSize(width, height, false); camera.aspect = width / height; camera.updateProjectionMatrix(); draw();
        };
        controls.addEventListener("change", draw);
        const observer = new ResizeObserver(fit); observer.observe(element);
        reset.current = () => { home(); draw(); };
        wire.current = on => { materials.forEach(material => { material.wireframe = on; }); draw(); };
        home(); fit(); setState("listo");
        cleanup = () => {
          observer.disconnect(); controls.dispose();
          object.traverse(child => { const mesh = child as import("three").Mesh; if (mesh.isMesh) mesh.geometry.dispose(); });
          materials.forEach(material => material.dispose());
          renderer.dispose(); renderer.domElement.remove();
        };
        if (disposed) cleanup();
      } catch { if (!disposed) setState("error"); }
    })();
    return () => { disposed = true; cleanup(); };
  }, [url, format]);

  return <div className="rounded-xl border border-[#e9e0d8] bg-white p-3" data-testid="cad-viewer">
    <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
      <p className="min-w-0 truncate text-sm font-semibold text-[#594775]">{name}</p>
      <div className="flex flex-wrap gap-2">
        <button type="button" className={BUTTON} onClick={() => reset.current()} disabled={state !== "listo"}><RotateCcw className="size-4" aria-hidden="true"/>Restablecer</button>
        <button type="button" className={BUTTON} aria-pressed={wireframe} disabled={state !== "listo"} onClick={() => { const next = !wireframe; setWireframe(next); wire.current(next); }}>Malla</button>
        <button type="button" className={BUTTON} onClick={onClose}><X className="size-4" aria-hidden="true"/>Cerrar</button>
      </div>
    </div>
    <div className="relative h-[55vh] min-h-[280px] w-full overflow-hidden rounded-lg bg-gradient-to-b from-[#f6eee7] to-[#ddd5ce]">
      <div ref={host} className="absolute inset-0"/>
      {state === "cargando" && <p className="absolute inset-0 flex items-center justify-center text-sm text-[#646072]" role="status">Cargando el modelo 3D…</p>}
      {state === "error" && <p className="absolute inset-0 flex items-center justify-center p-4 text-center text-sm text-[#a43542]" role="alert">No se pudo abrir este archivo en 3D. Puedes descargarlo y abrirlo en tu programa.</p>}
    </div>
    <p className="mt-2 text-xs text-[#6e6b7b]">Un dedo gira · pellizco acerca · dos dedos desplazan (mouse: arrastrar, rueda, clic derecho).</p>
  </div>;
}
