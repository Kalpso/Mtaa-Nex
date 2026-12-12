import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion, useMotionValue, useReducedMotion, useSpring, useTransform } from 'motion/react';
import { ChevronLeft, ChevronRight, Pause, Play } from 'lucide-react';
import mombasaPortImg from '../../assets/images/mombasa_port_cranes_1795780970714.jpg';
import fleetDispatchImg from '../../assets/images/fleet_pickup_dispatch_1795780969778.jpg';
import tradeHubImg from '../../assets/images/nairobi_trade_hub_1795780969197.jpg';
import portCorridorImg from '../../assets/images/port_freight_corridor_1795780360605.jpg';

interface ShowcaseSlide {
  id: string;
  code: string;
  title: string;
  layer: string;
  description: string;
  image: string;
  alt: string;
}

const SHOWCASE_SLIDES: ShowcaseSlide[] = [
  {
    id: 'ports',
    code: '01 · PORTS & CORRIDORS',
    title: 'Port Clearance to Inland Trade',
    layer: 'MTAANEX ID · Trade · Flow',
    description:
      'Connect verified importers, distributors, and clearing carriers from coastal container terminals to regional wholesale hubs.',
    image: mombasaPortImg,
    alt: 'East African maritime container port at sunset with ship-to-shore gantry cranes and docked cargo vessel',
  },
  {
    id: 'dispatch',
    code: '02 · TRUCKS & PICKUPS',
    title: 'Coordinated Freight & Last-Mile Dispatch',
    layer: 'MTAANEX Flow · Proof of Delivery',
    description:
      'Assign semi-trucks and regional pickup fleets across Nairobi and East Africa with dispatcher delivery windows and recipient POD.',
    image: fleetDispatchImg,
    alt: 'Heavy freight semi-trucks and commercial double-cab pickups docked at a Nairobi logistics loading bay at dusk',
  },
  {
    id: 'warehouse',
    code: '03 · BRANCH WAREHOUSES',
    title: 'Immutable Stock Ledgers & Transfers',
    layer: 'MTAANEX Ops · Weighted Cost',
    description:
      'Track branch receipts, goods received against POs, negative-stock protection, and two-step inter-branch inventory transfers.',
    image: tradeHubImg,
    alt: 'Modern East African distribution warehouse with neatly racked pallets, forklift, and operations staff inspecting stock',
  },
  {
    id: 'corridor',
    code: '04 · SETTLEMENT & SCALE',
    title: 'Reconciled Invoicing Across Parties',
    layer: 'MTAANEX Pay · Insight',
    description:
      'Issue minor-unit invoices from fulfilled purchase orders and reconcile Sandbox M-Pesa or bank payment references in one ledger.',
    image: portCorridorImg,
    alt: 'Aerial view of an East African container port logistics corridor with gantry cranes, stacked containers, and haulage trucks',
  },
];

export function CommercePhotoShowcase() {
  const prefersReducedMotion = useReducedMotion();
  const [activeIndex, setActiveIndex] = useState(0);
  const [autoPlay, setAutoPlay] = useState(true);
  const [imageError, setImageError] = useState<Record<string, boolean>>({});

  // Subtle 3D tilt tracking relative to pointer inside the showcase frame
  const mouseX = useMotionValue(0);
  const mouseY = useMotionValue(0);
  const smoothX = useSpring(mouseX, { stiffness: 140, damping: 24 });
  const smoothY = useSpring(mouseY, { stiffness: 140, damping: 24 });
  const rotateY = useTransform(smoothX, [-0.5, 0.5], [-3.2, 3.2]);
  const rotateX = useTransform(smoothY, [-0.5, 0.5], [2.4, -2.4]);

  useEffect(() => {
    if (!autoPlay || prefersReducedMotion) return;
    const timer = window.setInterval(() => {
      setActiveIndex((prev) => (prev + 1) % SHOWCASE_SLIDES.length);
    }, 5500);
    return () => window.clearInterval(timer);
  }, [autoPlay, prefersReducedMotion]);

  const activeSlide = SHOWCASE_SLIDES[activeIndex];

  function handlePointerMove(e: React.PointerEvent<HTMLDivElement>) {
    if (prefersReducedMotion) return;
    const rect = e.currentTarget.getBoundingClientRect();
    mouseX.set((e.clientX - rect.left) / rect.width - 0.5);
    mouseY.set((e.clientY - rect.top) / rect.height - 0.5);
  }

  function handlePointerLeave() {
    mouseX.set(0);
    mouseY.set(0);
  }

  return (
    <div style={{ perspective: 1200 }}>
      <motion.div
        onPointerMove={handlePointerMove}
        onPointerLeave={handlePointerLeave}
        style={prefersReducedMotion ? undefined : { rotateX, rotateY }}
        className="border border-hairline-strong bg-graphite rounded-xl overflow-hidden shadow-2xl will-change-transform"
      >
        {/* Main Editorial Photo Frame */}
        <div className="relative h-[320px] sm:h-[400px] w-full overflow-hidden bg-surface">
          <AnimatePresence mode="wait">
            <motion.div
              key={activeSlide.id}
              initial={prefersReducedMotion ? { opacity: 1 } : { opacity: 0, scale: 1.04 }}
              animate={prefersReducedMotion ? { opacity: 1 } : { opacity: 1, scale: 1 }}
              exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.985 }}
              transition={{ duration: 0.55, ease: [0.16, 1, 0.3, 1] }}
              className="absolute inset-0"
            >
              {imageError[activeSlide.id] ? (
                <div className="w-full h-full flex flex-col items-center justify-center p-6 text-center bg-arch-grid">
                  <p className="font-mono text-xs text-accent">{activeSlide.code}</p>
                  <p className="font-display text-lg font-semibold text-ivory mt-2">{activeSlide.title}</p>
                </div>
              ) : (
                <img
                  src={activeSlide.image}
                  alt={activeSlide.alt}
                  referrerPolicy="no-referrer"
                  onError={() => setImageError((prev) => ({ ...prev, [activeSlide.id]: true }))}
                  className="w-full h-full object-cover object-center"
                />
              )}
            </motion.div>
          </AnimatePresence>

          {/* Measured Contrast Scrim for WCAG AA Readability */}
          <div
            className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/35 to-black/10 pointer-events-none"
            aria-hidden="true"
          />

          {/* Bottom Editorial Caption Overlay */}
          <div className="absolute inset-x-0 bottom-0 p-5 sm:p-6 flex items-end justify-between gap-4">
            <div className="max-w-lg">
              <p className="font-mono text-[11px] text-[#F2A93B] tracking-wide">
                {activeSlide.code} · {activeSlide.layer}
              </p>
              <h2 className="font-display text-lg sm:text-2xl font-bold text-white mt-1 leading-tight">
                {activeSlide.title}
              </h2>
              <p className="text-xs sm:text-sm text-white/80 mt-1.5 leading-relaxed line-clamp-2">
                {activeSlide.description}
              </p>
            </div>

            <div className="hidden sm:flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setAutoPlay(false);
                  setActiveIndex((prev) => (prev - 1 + SHOWCASE_SLIDES.length) % SHOWCASE_SLIDES.length);
                }}
                aria-label="Previous operational scene"
                className="p-2 rounded-md border border-white/25 bg-black/55 text-white hover:bg-black/80 transition-colors"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => {
                  setAutoPlay(false);
                  setActiveIndex((prev) => (prev + 1) % SHOWCASE_SLIDES.length);
                }}
                aria-label="Next operational scene"
                className="p-2 rounded-md border border-white/25 bg-black/55 text-white hover:bg-black/80 transition-colors"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>

        {/* Clean Solid-Surface Scene Selector Dock */}
        <div className="border-t border-hairline bg-graphite p-3.5 sm:p-4 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label="Commercial infrastructure scenes">
            {SHOWCASE_SLIDES.map((slide, idx) => {
              const active = idx === activeIndex;
              return (
                <button
                  key={slide.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => {
                    setAutoPlay(false);
                    setActiveIndex(idx);
                  }}
                  className={`px-2.5 py-1.5 text-[11px] font-mono rounded-md border transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'bg-accent text-on-accent border-accent font-semibold'
                      : 'bg-surface border-hairline text-muted hover:text-ivory hover:border-hairline-strong'
                  }`}
                >
                  {slide.code}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => setAutoPlay((v) => !v)}
            aria-label={autoPlay ? 'Pause slideshow' : 'Play slideshow'}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-mono rounded-md border border-hairline bg-surface text-muted hover:text-ivory transition-colors whitespace-nowrap shrink-0"
          >
            {autoPlay ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
            <span>{autoPlay ? 'Pause' : 'Autoplay'}</span>
          </button>
        </div>
      </motion.div>
    </div>
  );
}
