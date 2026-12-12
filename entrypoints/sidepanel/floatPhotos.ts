import Matter from "matter-js";

const { Bodies, Body, Composite, Engine } = Matter;

// Keep native drag-and-drop in charge of the pointer. Spring each photo
// toward its layout slot so collisions can't push controls out of reach.
export function floatPhotos(tray: HTMLDivElement) {
  const cards = Array.from(tray.querySelectorAll<HTMLElement>(".card"));
  const folder = tray.closest(".folder-float") ?? tray;
  const engine = Engine.create({ gravity: { x: 0, y: 0 } });
  const slots = cards.map((card, i) => {
    const x = card.offsetLeft + card.offsetWidth / 2;
    const y = card.offsetTop + card.offsetHeight / 2;
    const body = Bodies.rectangle(
      x,
      y,
      card.offsetWidth + 4,
      card.offsetHeight + 4,
      {
        inertia: Infinity,
        frictionAir: 0.1,
        restitution: 0.55,
      },
    );
    return { card, x, y, body, phase: i * 2.4 };
  });
  Composite.add(
    engine.world,
    slots.map(({ body }) => body),
  );
  let frame = 0;
  let last = performance.now();
  function tick(now: number) {
    const dt = Math.min(1000 / 60, now - last);
    last = now;
    if (!folder.matches(":hover") && !tray.matches(":focus-within")) {
      const t = now / 1000;
      for (const { x, y, body, phase } of slots) {
        const k = body.mass * 0.000018;
        Body.applyForce(body, body.position, {
          x: (x - body.position.x + 5 * Math.sin(t * 0.9 + phase)) * k,
          y: (y - body.position.y + 5 * Math.cos(t * 1.3 + phase)) * k,
        });
      }
      Engine.update(engine, dt);
      for (const { card, body, x, y } of slots) {
        card.style.translate = `${(body.position.x - x).toFixed(1)}px ${(body.position.y - y).toFixed(1)}px`;
      }
    }
    frame = requestAnimationFrame(tick);
  }
  frame = requestAnimationFrame(tick);
  return () => {
    cancelAnimationFrame(frame);
    Composite.clear(engine.world, false);
    Engine.clear(engine);
    for (const card of cards) card.style.removeProperty("translate");
  };
}
