import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';

export type RawBody = { positions: number[]; indices: number[] };
export type Body = RawBody & { id: number; file: string };
const color = (on: boolean) => on ? 0xe8a33d : 0x8d8278;

export default function Preview({ bodies, selected, onSelect }: { bodies: Body[]; selected?: number; onSelect: (i?: number) => void }) {
  const host = useRef<HTMLDivElement>(null);
  const meshes = useRef<THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>[]>([]);
  const select = useRef(onSelect);
  select.current = onSelect;

  useEffect(() => {
    const el = host.current!;
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setPixelRatio(window.devicePixelRatio);
    renderer.setSize(el.clientWidth, el.clientHeight);
    el.appendChild(renderer.domElement);
    const scene = new THREE.Scene();
    scene.add(new THREE.HemisphereLight(0xffffff, 0x444444, 2.5));

    meshes.current = bodies.map(b => {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(b.positions, 3));
      g.setIndex(b.indices);
      const mesh = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: color(false), flatShading: true }));
      mesh.userData.body = b.id;
      mesh.add(new THREE.LineSegments(new THREE.EdgesGeometry(g, 30), new THREE.LineBasicMaterial({ color: 0x222222 })));
      scene.add(mesh);
      return mesh;
    });

    // Models share an origin, so line the files up next to each other
    let next = 0;
    for (const file of new Set(bodies.map(b => b.file))) {
      const group = meshes.current.filter((_, i) => bodies[i].file === file);
      const bounds = new THREE.Box3();
      group.forEach(m => bounds.expandByObject(m));
      const shift = next - bounds.min.x;
      group.forEach(m => { m.position.x = shift; });
      next += (bounds.max.x - bounds.min.x) * 1.15;
    }

    // Frame the whole model, with Z pointing up
    const box = new THREE.Box3().setFromObject(scene);
    const centre = box.getCenter(new THREE.Vector3());
    const size = box.getSize(new THREE.Vector3()).length();
    const camera = new THREE.PerspectiveCamera(40, el.clientWidth / el.clientHeight, size / 100, size * 10);
    camera.up.set(0, 0, 1);
    camera.position.copy(centre).add(new THREE.Vector3(1, -1, 0.8).normalize().multiplyScalar(size * 1.5));
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.copy(centre);
    controls.update();
    const draw = () => renderer.render(scene, camera);
    controls.addEventListener('change', draw);

    let down = [0, 0];
    renderer.domElement.onpointerdown = e => { down = [e.clientX, e.clientY]; };
    renderer.domElement.onpointerup = e => {
      if (Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 4) return; // was a drag
      const r = renderer.domElement.getBoundingClientRect();
      const ray = new THREE.Raycaster();
      ray.setFromCamera(new THREE.Vector2((e.clientX - r.left) / r.width * 2 - 1, -(e.clientY - r.top) / r.height * 2 + 1), camera);
      select.current(ray.intersectObjects(meshes.current, false)[0]?.object.userData.body);
    };
    const observer = new ResizeObserver(() => {
      renderer.setSize(el.clientWidth, el.clientHeight);
      camera.aspect = el.clientWidth / el.clientHeight;
      camera.updateProjectionMatrix();
      draw();
    });
    observer.observe(el);
    renderer.domElement.addEventListener('redraw', draw);

    return () => {
      observer.disconnect();
      controls.dispose();
      scene.traverse(o => { if (o instanceof THREE.Mesh || o instanceof THREE.LineSegments) { o.geometry.dispose(); (o.material as THREE.Material).dispose(); } });
      renderer.dispose();
      renderer.domElement.remove();
    };
  }, [bodies]);

  useEffect(() => {
    meshes.current.forEach(m => m.material.color.set(color(m.userData.body === selected)));
    host.current?.querySelector('canvas')?.dispatchEvent(new Event('redraw'));
  }, [selected, bodies]);

  return <div ref={host} className="h-64 md:h-80 overflow-hidden touch-none [&_canvas]:block" />;
}
