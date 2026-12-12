import React, { useEffect, useRef } from 'react';

interface DustParticle {
  x: number; // normalized [0..1]
  y: number; // normalized [0..1]
  z: number; // depth [0.25..1.0] (1 = nearest)
  vx: number;
  vy: number;
  size: number;
  alpha: number;
  tone: 'amber' | 'cobalt' | 'neutral';
  shape: 'dot' | 'diamond';
  phase: number;
}

/**
 * Subtle floating "data-dust" particle layer rendered on a lightweight 2D canvas
 * above the parallax watermark background. Responds smoothly to pointer movement
 * per particle depth plane and pauses automatically when off-screen, hidden,
 * or when prefers-reduced-motion is enabled.
 */
export function DataDustLayer({
  theme,
  className = '',
}: {
  theme: 'dark' | 'light';
  className?: string;
}) {
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const wrapper = wrapperRef.current;
    const canvas = canvasRef.current;
    if (!wrapper || !canvas) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const isDark = theme === 'dark';
    const isNarrow = window.innerWidth < 768;
    const count = isNarrow ? 26 : 48;

    // Seed deterministic-feel particle field across 3 depth planes
    const particles: DustParticle[] = Array.from({ length: count }, (_, idx) => {
      const z = 0.25 + ((idx * 0.6180339887) % 1) * 0.75;
      const toneRoll = idx % 5;
      const tone: DustParticle['tone'] =
        toneRoll === 0 || toneRoll === 2
          ? 'amber'
          : toneRoll === 1 || toneRoll === 3
          ? 'cobalt'
          : 'neutral';
      return {
        x: Math.random(),
        y: Math.random(),
        z,
        vx: (Math.random() - 0.5) * 0.012 * z,
        vy: -(0.006 + Math.random() * 0.014) * z,
        size: 0.9 + z * 1.35,
        alpha: 0.14 + z * 0.24,
        tone,
        shape: idx % 4 === 0 ? 'diamond' : 'dot',
        phase: Math.random() * Math.PI * 2,
      };
    });

    let width = Math.max(300, wrapper.clientWidth);
    let height = Math.max(300, wrapper.clientHeight);
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    const resizeCanvas = () => {
      width = Math.max(300, wrapper.clientWidth);
      height = Math.max(300, wrapper.clientHeight);
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resizeCanvas();

    const targetPointer = { x: 0, y: 0 };
    const currentPointer = { x: 0, y: 0 };

    const handlePointerMove = (e: PointerEvent) => {
      if (prefersReducedMotion) return;
      targetPointer.x = (e.clientX / Math.max(1, window.innerWidth) - 0.5) * 2;
      targetPointer.y = (e.clientY / Math.max(1, window.innerHeight) - 0.5) * 2;
    };

    const handlePointerLeave = () => {
      targetPointer.x = 0;
      targetPointer.y = 0;
    };

    let isIntersecting = true;
    let isPageVisible = document.visibilityState === 'visible';
    let rafId = 0;
    let lastTs = performance.now();
    let elapsed = 0;

    const getColor = (tone: DustParticle['tone'], alpha: number) => {
      if (tone === 'amber') {
        return isDark ? `rgba(242, 169, 59, ${alpha})` : `rgba(180, 83, 9, ${alpha})`;
      }
      if (tone === 'cobalt') {
        return isDark ? `rgba(96, 165, 250, ${alpha})` : `rgba(29, 78, 216, ${alpha})`;
      }
      return isDark ? `rgba(243, 246, 251, ${alpha * 0.75})` : `rgba(15, 23, 42, ${alpha * 0.65})`;
    };

    const renderFrame = (dt: number) => {
      elapsed += dt;
      ctx.clearRect(0, 0, width, height);

      const damp = 1 - Math.exp(-4.5 * dt);
      currentPointer.x += (targetPointer.x - currentPointer.x) * damp;
      currentPointer.y += (targetPointer.y - currentPointer.y) * damp;

      const maxParallaxPx = isNarrow ? 16 : 36;

      for (let i = 0; i < particles.length; i++) {
        const p = particles[i];

        if (!prefersReducedMotion) {
          p.x += p.vx * dt;
          p.y += p.vy * dt;

          if (p.x < -0.03) p.x = 1.03;
          if (p.x > 1.03) p.x = -0.03;
          if (p.y < -0.03) p.y = 1.03;
          if (p.y > 1.03) p.y = -0.03;
        }

        // Depth-scaled mouse response for genuine 3D parallax separation
        const px = p.x * width + currentPointer.x * maxParallaxPx * p.z;
        const py = p.y * height + currentPointer.y * maxParallaxPx * p.z;

        const twinkle = prefersReducedMotion
          ? 1
          : 0.78 + 0.22 * Math.sin(elapsed * 1.4 + p.phase);
        const alpha = p.alpha * twinkle;

        ctx.fillStyle = getColor(p.tone, alpha);

        if (p.shape === 'diamond') {
          const r = p.size * 1.25;
          ctx.beginPath();
          ctx.moveTo(px, py - r);
          ctx.lineTo(px + r, py);
          ctx.lineTo(px, py + r);
          ctx.lineTo(px - r, py);
          ctx.closePath();
          ctx.fill();
        } else {
          ctx.beginPath();
          ctx.arc(px, py, p.size, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    };

    const loop = (now: number) => {
      if (!isIntersecting || !isPageVisible || prefersReducedMotion) {
        rafId = 0;
        return;
      }
      const dt = Math.min((now - lastTs) / 1000, 0.05);
      lastTs = now;
      renderFrame(dt);
      rafId = window.requestAnimationFrame(loop);
    };

    const startLoopIfAllowed = () => {
      if (prefersReducedMotion || !isIntersecting || !isPageVisible || rafId !== 0) return;
      lastTs = performance.now();
      rafId = window.requestAnimationFrame(loop);
    };

    const stopLoop = () => {
      if (rafId !== 0) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
    };

    // Draw initial crisp frame immediately
    renderFrame(0.016);
    startLoopIfAllowed();

    let observer: IntersectionObserver | null = null;
    if (typeof IntersectionObserver !== 'undefined') {
      observer = new IntersectionObserver(
        (entries) => {
          const entry = entries[0];
          if (!entry) return;
          isIntersecting = entry.isIntersecting;
          if (isIntersecting && isPageVisible) {
            startLoopIfAllowed();
          } else {
            stopLoop();
          }
        },
        { threshold: 0 }
      );
      observer.observe(wrapper);
    }

    const onVisibility = () => {
      isPageVisible = document.visibilityState === 'visible';
      if (isPageVisible && isIntersecting) {
        startLoopIfAllowed();
      } else {
        stopLoop();
      }
    };

    const resizeObserver = new ResizeObserver(() => {
      resizeCanvas();
      if (prefersReducedMotion) renderFrame(0);
    });
    resizeObserver.observe(wrapper);

    window.addEventListener('pointermove', handlePointerMove, { passive: true });
    document.addEventListener('pointerleave', handlePointerLeave);
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      stopLoop();
      observer?.disconnect();
      resizeObserver.disconnect();
      window.removeEventListener('pointermove', handlePointerMove);
      document.removeEventListener('pointerleave', handlePointerLeave);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [theme]);

  return (
    <div
      ref={wrapperRef}
      aria-hidden="true"
      className={`pointer-events-none select-none overflow-hidden ${className}`}
    >
      <canvas ref={canvasRef} className="block w-full h-full" />
    </div>
  );
}
