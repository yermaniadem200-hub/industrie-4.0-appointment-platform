import { useEffect, useRef, useState } from "react";

const motion = "280ms cubic-bezier(.2,.8,.2,1)";

export function PasswordOwl({ watching }: { watching: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const [blink, setBlink] = useState(false);
  const [look, setLook] = useState({ x: 0, y: 0, pupil: 0 });
  const eyesOpen = watching ? !blink : blink;

  useEffect(() => {
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    if (media.matches) return;
    let cancelled = false;
    let waitTimer = 0;
    let shutTimer = 0;
    const schedule = () => {
      waitTimer = window.setTimeout(
        () => {
          if (cancelled) return;
          setBlink(true);
          shutTimer = window.setTimeout(() => {
            if (cancelled) return;
            setBlink(false);
            schedule();
          }, 150);
        },
        2600 + Math.random() * 2600,
      );
    };
    schedule();
    return () => {
      cancelled = true;
      window.clearTimeout(waitTimer);
      window.clearTimeout(shutTimer);
    };
  }, []);

  useEffect(() => {
    const node = ref.current;
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    if (!node || media.matches) return;
    let frame = 0;
    const onMove = (event: PointerEvent) => {
      if (frame) return;
      const point = { x: event.clientX, y: event.clientY };
      frame = window.requestAnimationFrame(() => {
        frame = 0;
        const box = node.getBoundingClientRect();
        const dx = point.x - (box.left + box.width / 2);
        const dy = point.y - (box.top + box.height / 2);
        setLook({
          x: clamp(dx / 45, -4, 4),
          y: clamp(dy / 55, -3, 3),
          pupil: clamp(dx / 80, -2.2, 2.2),
        });
      });
    };
    window.addEventListener("pointermove", onMove);
    return () => {
      window.removeEventListener("pointermove", onMove);
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, []);

  return (
    <div ref={ref} className="flex justify-center" aria-hidden="true">
      <svg
        viewBox="0 0 120 108"
        className="h-20 w-auto overflow-visible"
        data-watching={watching ? "true" : "false"}
      >
        <ellipse cx="60" cy="104" rx="22" ry="3" fill="#000" opacity="0.06" />
        <g
          style={{
            transform: `translate(${look.x}px, ${look.y}px)`,
            transition: "transform 180ms ease-out",
          }}
        >
          <path d="M30 46 36 12 50 38Z" fill="#E7C29A" />
          <path d="M90 46 84 12 70 38Z" fill="#E7C29A" />
          <path d="M33 42 37 22 46 36Z" fill="#C47B62" />
          <path d="M87 42 83 22 74 36Z" fill="#C47B62" />
          <ellipse cx="60" cy="64" rx="36" ry="34" fill="#F3D2AA" />
          <ellipse cx="60" cy="58" rx="28" ry="22" fill="#FBE6CF" />
          <Eye cx={46} open={eyesOpen} pupil={look.pupil} />
          <Eye cx={74} open={eyesOpen} pupil={look.pupil} />
          <path d="M54 66h12l-6 9Z" fill="#E08A3C" />
          <Wing cx={28} open={watching} cover="translate(18px, -18px)" />
          <Wing cx={92} open={watching} cover="translate(-18px, -18px)" />
        </g>
      </svg>
    </div>
  );
}

function Eye({ cx, open, pupil }: { cx: number; open: boolean; pupil: number }) {
  return (
    <g>
      <circle cx={cx} cy="54" r="11" fill="#fff" />
      <g style={{ transform: `translate(${pupil}px, 0)`, transition: "transform 180ms ease-out" }}>
        <circle cx={cx + 1.5} cy="56" r="5" fill="#3A2A22" />
        <circle cx={cx + 3} cy="54" r="1.6" fill="#fff" />
      </g>
      <ellipse
        cx={cx}
        cy="54"
        rx="12"
        ry="12"
        fill="#FBE6CF"
        style={{
          transformBox: "fill-box",
          transformOrigin: "center",
          transform: open ? "scaleY(0)" : "scaleY(1)",
          transition: `transform ${motion}`,
        }}
      />
      <path
        d={`M${cx - 10} 55 Q${cx} 63 ${cx + 10} 55`}
        fill="none"
        stroke="#C47B62"
        strokeWidth="2.2"
        strokeLinecap="round"
        style={{ opacity: open ? 0 : 1, transition: `opacity ${motion}` }}
      />
    </g>
  );
}

function Wing({ cx, open, cover }: { cx: number; open: boolean; cover: string }) {
  return (
    <ellipse
      cx={cx}
      cy="72"
      rx="16"
      ry="10"
      fill="#E4B583"
      style={{
        transformBox: "fill-box",
        transformOrigin: "center",
        transform: open ? "translate(0, 0)" : cover,
        transition: `transform ${motion}`,
      }}
    />
  );
}

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}
