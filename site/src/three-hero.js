// Golden particle fleece for the landing hero. Client-only; imported lazily.
import * as THREE from "three";

export function start(canvas) {
  if (!canvas) return () => {};
  const renderer = new THREE.WebGLRenderer({
    canvas,
    alpha: true,
    antialias: true,
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 100);
  camera.position.set(0, 0, 9.5);

  const N = 1700;
  const positions = new Float32Array(N * 3);
  const colors = new Float32Array(N * 3);
  const color = new THREE.Color();
  for (let i = 0; i < N; i++) {
    const t = i / N;
    const phi = Math.acos(1 - 2 * t);
    const theta = Math.PI * (1 + Math.sqrt(5)) * i;
    const r = 2.5 + Math.pow(Math.abs(Math.sin(t * 21.7)), 2.2) * 1.8;
    const swirl = t * 7.0;
    const x = Math.cos(theta + swirl) * Math.sin(phi) * r;
    const y = Math.cos(phi) * r * 0.92 + Math.sin(t * Math.PI * 5) * 0.22;
    const z = Math.sin(theta + swirl) * Math.sin(phi) * r;
    positions[i * 3] = x;
    positions[i * 3 + 1] = y;
    positions[i * 3 + 2] = z;
    color.setHSL(
      0.105 - Math.random() * 0.035,
      0.85,
      0.5 + Math.random() * 0.28,
    );
    colors[i * 3] = color.r;
    colors[i * 3 + 1] = color.g;
    colors[i * 3 + 2] = color.b;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  const material = new THREE.PointsMaterial({
    size: 0.052,
    vertexColors: true,
    transparent: true,
    opacity: 0.92,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    sizeAttenuation: true,
  });
  const points = new THREE.Points(geometry, material);
  points.rotation.z = 0.35;
  scene.add(points);

  // soft core glow
  const glowGeo = new THREE.BufferGeometry();
  const glowPos = new Float32Array(N * 3);
  for (let i = 0; i < N; i++) {
    glowPos[i * 3] = positions[i * 3] * 1.55 + (Math.random() - 0.5) * 4;
    glowPos[i * 3 + 1] =
      positions[i * 3 + 1] * 1.55 + (Math.random() - 0.5) * 4;
    glowPos[i * 3 + 2] =
      positions[i * 3 + 2] * 1.55 + (Math.random() - 0.5) * 4;
  }
  const glowGeometry = new THREE.BufferGeometry();
  glowGeometry.setAttribute("position", new THREE.BufferAttribute(glowPos, 3));
  const glowMaterial = new THREE.PointsMaterial({
    size: 0.028,
    color: 0xf2b62d,
    transparent: true,
    opacity: 0.28,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const glow = new THREE.Points(glowGeometry, glowMaterial);
  scene.add(glow);

  let targetX = 0;
  let targetY = 0;
  const onPointer = (e) => {
    const w = window.innerWidth || 1;
    const h = window.innerHeight || 1;
    targetY = (e.clientX / w - 0.5) * 0.9;
    targetX = (e.clientY / h - 0.5) * 0.5;
  };
  window.addEventListener("pointermove", onPointer, { passive: true });

  const reduceMotion =
    window.matchMedia &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  let raf = 0;
  let running = true;
  let visible = true;

  const resize = () => {
    const host = canvas.parentElement || canvas;
    const w = host.clientWidth || 1;
    const h = host.clientHeight || 1;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    if (reduceMotion || !visible) renderer.render(scene, camera); // static frame stays correct
  };
  resize();
  window.addEventListener("resize", resize);

  const clock = new THREE.Clock();
  const tick = () => {
    if (!running || !visible) return;
    const dt = Math.min(clock.getDelta(), 0.05);
    points.rotation.y += dt * 0.11;
    points.rotation.x +=
      (targetX * 0.4 - points.rotation.x + 0.12) * 0.02 * 60 * dt;
    points.rotation.y += targetY * 0.15 * dt;
    glow.rotation.y -= dt * 0.03;
    glow.rotation.x = points.rotation.x * 0.5;
    renderer.render(scene, camera);
    raf = requestAnimationFrame(tick);
  };
  const kick = () => {
    if (!running || !visible || reduceMotion) return;
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(tick);
  };

  if (reduceMotion) {
    renderer.render(scene, camera); // one static frame, no loop
  } else {
    kick();
  }

  // pause the loop while the hero is scrolled out of view
  let io = null;
  if ("IntersectionObserver" in window) {
    io = new IntersectionObserver(
      (entries) => {
        visible = !!(entries[0] && entries[0].isIntersecting);
        if (visible) kick();
      },
      { threshold: 0.02 },
    );
    io.observe(canvas);
  }

  return () => {
    running = false;
    cancelAnimationFrame(raf);
    io?.disconnect();
    window.removeEventListener("pointermove", onPointer);
    window.removeEventListener("resize", resize);
    geometry.dispose();
    glowGeometry.dispose();
    material.dispose();
    glowMaterial.dispose();
    renderer.dispose();
  };
}
