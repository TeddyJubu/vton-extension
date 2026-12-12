import { useEffect, useRef } from "react";

export default function UploadOrb() {
  const host = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const element = host.current;
    if (!element) return;
    let disposed = false;
    let initialized = false;
    let renderer: import("three").WebGLRenderer | undefined;
    let geometry: import("three").SphereGeometry | undefined;
    let material: import("three").MeshStandardMaterial | undefined;

    async function renderSphere() {
      if (initialized) return;
      initialized = true;
      try {
        const THREE = await import("three");
        const target = host.current;
        if (disposed || !target) return;
        const scene = new THREE.Scene();
        const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
        camera.position.z = 4;
        geometry = new THREE.SphereGeometry(0.98, 36, 28);
        material = new THREE.MeshStandardMaterial({
          color: "#d5eaff",
          roughness: 0.48,
          metalness: 0.02,
          transparent: true,
          opacity: 0.82,
        });
        scene.add(new THREE.Mesh(geometry, material));
        scene.add(new THREE.AmbientLight(0xf7fbff, 1));
        const light = new THREE.DirectionalLight(0xffffff, 1.25);
        light.position.set(-1, 1.5, 3);
        scene.add(light);

        renderer = new THREE.WebGLRenderer({
          alpha: true,
          antialias: true,
          powerPreference: "low-power",
        });
        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
        renderer.setSize(56, 56, false);
        renderer.outputColorSpace = THREE.SRGBColorSpace;
        renderer.domElement.className = "upload-orb-canvas";
        renderer.domElement.setAttribute("aria-hidden", "true");
        target.appendChild(renderer.domElement);
        target.dataset.rendered = "true";
        renderer.render(scene, camera);
      } catch {
        const target = host.current;
        if (!disposed && target) target.dataset.rendered = "fallback";
      }
    }

    element.addEventListener("pointerenter", renderSphere);
    element.addEventListener("focusin", renderSphere);
    element.addEventListener("pointerdown", renderSphere);
    return () => {
      disposed = true;
      element.removeEventListener("pointerenter", renderSphere);
      element.removeEventListener("focusin", renderSphere);
      element.removeEventListener("pointerdown", renderSphere);
      geometry?.dispose();
      material?.dispose();
      renderer?.dispose();
      renderer?.forceContextLoss();
      renderer?.domElement.remove();
    };
  }, []);

  return (
    <span className="upload-orb" ref={host}>
      <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path
          d="M12 15V4m0 0 4 4m-4-4-4 4M5 14v5h14v-5"
          stroke="currentColor"
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeWidth="1.7"
        />
      </svg>
    </span>
  );
}
