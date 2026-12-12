import React, { useEffect, useRef, useState } from 'react';
import { motion, useMotionValue, useReducedMotion, useSpring, useTransform } from 'motion/react';
import portCorridorImg from '../assets/images/port_freight_corridor_1795780360605.jpg';
import trucksPickupImg from '../assets/images/trucks_pickup_logistics_1795780361063.jpg';

/**
 * Real photographic watermark featuring maritime container ports,
 * heavy freight semi-trucks, box delivery trucks, and commercial pickups.
 * Uses IntersectionObserver + passive scroll-activity gating so parallax
 * updates only run while visible and actively scrolling, releasing GPU
 * compositor layers when idle or off-screen.
 */
export function LogisticsWatermark({
  variant = 'website',
  className = '',
}: {
  variant?: 'website' | 'workspace' | 'auth';
  className?: string;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const prefersReducedMotion = useReducedMotion();

  const [isIntersecting, setIsIntersecting] = useState(true);
  const [isPageVisible, setIsPageVisible] = useState(
    () => typeof document === 'undefined' || document.visibilityState === 'visible'
  );
  const [isActivelyScrolling, setIsActivelyScrolling] = useState(false);

  const scrollProgressMV = useMotionValue(0);
  const smoothProgress = useSpring(scrollProgressMV, {
    stiffness: 110,
    damping: 26,
    restDelta: 0.001,
  });

  // Far depth plane: Maritime port horizon & gantry cranes
  const portY = useTransform(smoothProgress, [0, 1], ['0%', '-7%']);
  const portX = useTransform(smoothProgress, [0, 1], ['0%', '-1.2%']);
  const portScale = useTransform(smoothProgress, [0, 1], [1.04, 1.09]);

  // Near depth plane: Freight semi-trucks, box trucks & utility pickups
  const fleetY = useTransform(smoothProgress, [0, 1], ['2%', '-13%']);
  const fleetX = useTransform(smoothProgress, [0, 1], ['0%', '1.5%']);
  const fleetScale = useTransform(smoothProgress, [0, 1], [1.05, 1.13]);

  const parallaxAllowed = variant === 'website' && !prefersReducedMotion;
  const parallaxActive = parallaxAllowed && isIntersecting && isPageVisible;

  // Observe container visibility via IntersectionObserver
  useEffect(() => {
    if (!parallaxAllowed) return;
    const node = containerRef.current;
    if (!node || typeof IntersectionObserver === 'undefined') return;

    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (!entry) return;
        const visible = entry.isIntersecting;
        setIsIntersecting(visible);
        if (!visible) {
          setIsActivelyScrolling(false);
          smoothProgress.jump(scrollProgressMV.get());
        }
      },
      { threshold: 0 }
    );

    observer.observe(node);
    return () => observer.disconnect();
  }, [parallaxAllowed, scrollProgressMV, smoothProgress]);

  // Pause parallax when browser tab is hidden
  useEffect(() => {
    if (!parallaxAllowed || typeof document === 'undefined') return;
    const onVisibility = () => {
      const visible = document.visibilityState === 'visible';
      setIsPageVisible(visible);
      if (!visible) {
        setIsActivelyScrolling(false);
        smoothProgress.jump(scrollProgressMV.get());
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, [parallaxAllowed, scrollProgressMV, smoothProgress]);

  // Attach passive scroll listener only while intersecting & tab visible; release idle GPU hints
  useEffect(() => {
    if (!parallaxActive || typeof window === 'undefined') return;

    let rafId = 0;
    let idleTimerId = 0;

    const computeScrollProgress = () => {
      const docEl = document.documentElement;
      const maxScroll = Math.max(1, docEl.scrollHeight - window.innerHeight);
      return Math.min(1, Math.max(0, window.scrollY / maxScroll));
    };

    // Sync current scroll position once without keeping animation running
    scrollProgressMV.jump(computeScrollProgress());

    const handleScroll = () => {
      setIsActivelyScrolling(true);
      window.clearTimeout(idleTimerId);
      idleTimerId = window.setTimeout(() => {
        setIsActivelyScrolling(false);
      }, 180);

      if (rafId !== 0) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = 0;
        scrollProgressMV.set(computeScrollProgress());
      });
    };

    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', handleScroll);
      window.cancelAnimationFrame(rafId);
      window.clearTimeout(idleTimerId);
    };
  }, [parallaxActive, scrollProgressMV]);

  const imageOpacity =
    variant === 'workspace'
      ? 'opacity-[0.065] dark:opacity-[0.075]'
      : variant === 'auth'
      ? 'opacity-[0.13] dark:opacity-[0.15]'
      : 'opacity-[0.11] dark:opacity-[0.14]';

  const layerWillChange = parallaxActive && isActivelyScrolling ? 'will-change-transform' : '';

  return (
    <div
      ref={containerRef}
      aria-hidden="true"
      className={`pointer-events-none select-none overflow-hidden bg-obsidian ${className}`}
    >
      {variant === 'auth' ? (
        <div className="relative w-full h-full">
          <img
            src={trucksPickupImg}
            alt=""
            referrerPolicy="no-referrer"
            className={`w-full h-full object-cover object-center grayscale contrast-125 ${imageOpacity}`}
          />
          <div
            className="absolute inset-0"
            style={{
              background:
                'radial-gradient(circle at center, transparent 15%, var(--token-canvas) 88%)',
            }}
          />
        </div>
      ) : (
        <div className="relative w-full h-full grid grid-cols-1 grid-rows-2 lg:grid-cols-2 lg:grid-rows-1">
          {/* Far plane: Maritime Container Port */}
          <div className="relative h-full w-full overflow-hidden">
            <motion.div
              className={`absolute -inset-x-[4%] -inset-y-[14%] ${layerWillChange}`}
              style={
                parallaxAllowed
                  ? { y: portY, x: portX, scale: portScale }
                  : { scale: 1.03 }
              }
            >
              <img
                src={portCorridorImg}
                alt=""
                referrerPolicy="no-referrer"
                className={`w-full h-full object-cover object-center grayscale contrast-125 ${imageOpacity}`}
              />
            </motion.div>
          </div>

          {/* Near plane: Trucks & Pickups Logistics Corridor */}
          <div className="relative h-full w-full overflow-hidden">
            <motion.div
              className={`absolute -inset-x-[4%] -inset-y-[14%] ${layerWillChange}`}
              style={
                parallaxAllowed
                  ? { y: fleetY, x: fleetX, scale: fleetScale }
                  : { scale: 1.03 }
              }
            >
              <img
                src={trucksPickupImg}
                alt=""
                referrerPolicy="no-referrer"
                className={`w-full h-full object-cover object-center grayscale contrast-125 ${imageOpacity}`}
              />
            </motion.div>
          </div>

          {/* Soft seam blend and edge fade into canvas */}
          <div
            className="absolute inset-0"
            style={{
              background:
                'linear-gradient(180deg, var(--token-canvas) 0%, transparent 18%, transparent 82%, var(--token-canvas) 100%)',
            }}
          />
          <div
            className="absolute inset-y-0 left-1/2 -translate-x-1/2 w-36 hidden lg:block"
            style={{
              background:
                'linear-gradient(90deg, transparent 0%, var(--token-canvas) 50%, transparent 100%)',
            }}
          />
        </div>
      )}
    </div>
  );
}
