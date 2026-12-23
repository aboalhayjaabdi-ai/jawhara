"use client";

import { useEffect, useId, useRef, useState } from "react";
import { STATURE_DEFAULT_CM, STATURE_MAX_CM, STATURE_MIN_CM } from "@/lib/bag-size/anthropometry";
import { BAG_SHAPE_LABEL, CARRY_MODE_LABEL, formatCm, type BagSizeSpec, type CarryMode } from "@/lib/bag-size/spec";
import { BACKGROUND, BagSizeScene, type ViewName } from "./scene";
import jawharaImageLoader from "@/lib/image-loader";
import { bagPhotoCutout, type BagPhotoSource } from "@/lib/bag-size/photo-cutouts";

/**
 * The product photo at a size that is sharp on the model but quick to load -- or, for a white bag
 * on a pale background, the guide's own cut-out of that same photo (the product page is unchanged).
 */
function bagPhoto(src: string): BagPhotoSource {
  return bagPhotoCutout(src) ?? { url: jawharaImageLoader({ src, width: 960 }) };
}

const VIEWS: { id: ViewName; label: string }[] = [
  { id: "front", label: "Framifrån" },
  { id: "side", label: "Från sidan" },
  { id: "back", label: "Bakifrån" },
  { id: "detail", label: "Närbild" },
];

function Segmented<T extends string>({ options, value, onChange, label }: { options: { id: T; label: string }[]; value: T | null; onChange: (v: T) => void; label: string }) {
  return (
    <div role="radiogroup" aria-label={label} className="flex w-full border border-black/80">
      {options.map((o, i) => (
        <button
          key={o.id}
          type="button"
          role="radio"
          aria-checked={o.id === value}
          onClick={() => onChange(o.id)}
          className={`h-10 min-w-0 flex-1 px-1.5 text-[10.5px] font-semibold uppercase tracking-[0.12em] transition-colors sm:text-[11px] ${i > 0 ? "border-l border-black/80" : ""} ${
            o.id === value ? "bg-black text-white" : "bg-transparent text-black [@media(hover:hover)]:hover:bg-black/5"
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export default function BagSizeModal({ spec, title, image, onClose }: { spec: BagSizeSpec; title: string; image?: string | null; onClose: () => void }) {
  const canvasRef = useRef<HTMLDivElement>(null);
  const labelsRef = useRef<HTMLDivElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<BagSizeScene | null>(null);
  const [stature, setStature] = useState(STATURE_DEFAULT_CM);
  const [mode, setMode] = useState<CarryMode>(spec.carryModes[0]);
  const [view, setView] = useState<ViewName>("overview");
  const [showDims, setShowDims] = useState(false);
  const [hintVisible, setHintVisible] = useState(true);
  const [failed, setFailed] = useState(false);
  const [photoShown, setPhotoShown] = useState(false);
  const headingId = useId();
  const sliderId = useId();

  // Create the scene once; tear everything (GPU memory included) down on close.
  useEffect(() => {
    if (!canvasRef.current || !labelsRef.current) return;
    let scene: BagSizeScene;
    try {
      scene = new BagSizeScene(canvasRef.current, labelsRef.current, spec, image ? bagPhoto(image) : null);
    } catch {
      setFailed(true);
      return;
    }
    scene.onChange = () => setPhotoShown(scene.photoShown);
    sceneRef.current = scene;
    return () => {
      scene.dispose();
      sceneRef.current = null;
    };
  }, [spec, image]);

  useEffect(() => {
    sceneRef.current?.setStature(stature);
  }, [stature]);
  useEffect(() => {
    sceneRef.current?.setCarryMode(mode);
  }, [mode]);
  useEffect(() => {
    sceneRef.current?.setShowDimensions(showDims);
  }, [showDims]);

  // Expose measured world-space values for QA / automated tests (cheap, read on demand).
  useEffect(() => {
    const el = canvasRef.current;
    const s = sceneRef.current;
    if (!el || !s) return;
    const m = s.measure();
    el.dataset.bagSize = `${m.bagWidthCm.toFixed(2)}x${m.bagHeightCm.toFixed(2)}x${m.bagDepthCm.toFixed(2)}`;
    el.dataset.mannequinHeight = m.mannequinHeightCm.toFixed(2);
    el.dataset.carryMode = mode;
    el.dataset.bagPhoto = photoShown ? "1" : "0";
  }, [stature, mode, photoShown]);

  // Modal behaviour: lock page scroll, Escape closes, keep Tab inside the dialog.
  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    dialogRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      if (e.key === "Tab" && dialogRef.current) {
        const f = dialogRef.current.querySelectorAll<HTMLElement>("button, input, [tabindex]:not([tabindex='-1'])");
        if (!f.length) return;
        const first = f[0];
        const last = f[f.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      document.removeEventListener("keydown", onKey);
    };
  }, [onClose]);

  const chooseView = (v: ViewName) => {
    setView(v);
    sceneRef.current?.setView(v);
  };

  const dims = [
    { label: "Bredd", value: spec.widthCm },
    { label: "Höjd", value: spec.heightCm },
    { label: "Djup", value: spec.depthCm },
  ];

  return (
    <div className="fixed inset-0 z-[80] flex items-stretch justify-center bg-black/45 lg:items-center lg:p-8" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={headingId}
        tabIndex={-1}
        className="relative flex h-[100dvh] w-full flex-col overflow-hidden outline-none lg:h-[min(88vh,820px)] lg:max-w-[1180px] lg:flex-row lg:shadow-2xl"
        style={{ background: BACKGROUND }}
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Stäng storleksguiden"
          className="absolute right-3 top-3 z-20 flex h-10 w-10 items-center justify-center rounded-full bg-white/80 text-black backdrop-blur transition hover:bg-white"
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden>
            <path d="M5 5l14 14M19 5 5 19" />
          </svg>
        </button>

        {/* 3D view */}
        <div className="relative min-h-0 flex-1">
          <div
            ref={canvasRef}
            className="absolute inset-0 cursor-grab active:cursor-grabbing"
            data-testid="bag-size-canvas"
            onPointerDown={() => setHintVisible(false)}
            onWheel={() => setHintVisible(false)}
            aria-label={`3D-vy: ${title} bredvid en ${stature} cm lång modell`}
            role="img"
          />
          <div ref={labelsRef} className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden />

          {failed && (
            <div className="absolute inset-0 flex items-center justify-center p-8 text-center text-sm leading-6 text-black/70">
              3D-visningen kunde inte startas i den här webbläsaren. Väskans mått: {dims.map((d) => `${d.label.toLowerCase()} ${formatCm(d.value)}`).join(", ")}.
            </div>
          )}

          <div
            className={`pointer-events-none absolute inset-x-0 bottom-[62px] flex items-center justify-center gap-2 text-[10.5px] uppercase tracking-[0.16em] text-black/55 transition-opacity duration-500 ${hintVisible ? "opacity-100" : "opacity-0"}`}
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden>
              <path d="M4 12a8 8 0 0 1 14.5-4.6M20 12a8 8 0 0 1-14.5 4.6" />
              <path d="M18.5 3.5v4h-4M5.5 20.5v-4h4" />
            </svg>
            <span className="hidden sm:inline">Dra för att rotera · scrolla eller nyp för att zooma</span>
            <span className="sm:hidden">Dra för att rotera · nyp för att zooma</span>
          </div>

          <div className="absolute inset-x-3 bottom-3 sm:inset-x-auto sm:left-1/2 sm:w-[440px] sm:-translate-x-1/2">
            <div className="bg-[#F0EFEB]/85 backdrop-blur-sm">
              <Segmented label="Visningsvinkel" options={VIEWS} value={view === "overview" ? null : view} onChange={chooseView} />
            </div>
          </div>
        </div>

        {/* Controls */}
        <aside className="max-h-[46dvh] shrink-0 overflow-y-auto border-t border-black/10 bg-[#F0EFEB] px-5 pb-6 pt-5 lg:max-h-none lg:w-[340px] lg:border-l lg:border-t-0 lg:px-7 lg:pt-9">
          <div className="text-[10.5px] font-semibold uppercase tracking-[0.2em] text-black/55">Storleksguide i 3D</div>
          <h2 id={headingId} className="mt-2 pr-10 font-serif text-[24px] leading-tight lg:text-[28px]">
            {title}
          </h2>

          <div className="mt-5 grid grid-cols-3 gap-3 border-y border-black/10 py-4" data-testid="bag-size-dimensions">
            {dims.map((d) => (
              <div key={d.label}>
                <div className="text-[10px] uppercase tracking-[0.14em] text-black/55">{d.label}</div>
                <div className="mt-1 text-[17px] tabular-nums">{formatCm(d.value)}</div>
              </div>
            ))}
          </div>

          <div className="mt-6">
            <div className="flex items-baseline justify-between">
              <label htmlFor={sliderId} className="text-[10.5px] font-semibold uppercase tracking-[0.16em]">
                Modellens längd
              </label>
              <span className="text-[15px] tabular-nums" aria-live="polite">
                {stature} cm
              </span>
            </div>
            <input
              id={sliderId}
              type="range"
              min={STATURE_MIN_CM}
              max={STATURE_MAX_CM}
              step={1}
              value={stature}
              onChange={(e) => setStature(Number(e.target.value))}
              className="mt-3 h-6 w-full cursor-pointer accent-black"
              aria-valuetext={`${stature} centimeter`}
            />
            <div className="mt-1 flex justify-between text-[10.5px] tabular-nums text-black/45">
              <span>{STATURE_MIN_CM} cm</span>
              <button type="button" onClick={() => setStature(STATURE_DEFAULT_CM)} className="underline-offset-2 hover:underline">
                Återställ {STATURE_DEFAULT_CM} cm
              </button>
              <span>{STATURE_MAX_CM} cm</span>
            </div>
            <p className="mt-2 text-[11.5px] leading-5 text-black/55">Väskan behåller alltid sin verkliga storlek – bara modellen ändras.</p>
          </div>

          {spec.carryModes.length > 1 && (
            <div className="mt-6">
              <div className="mb-2.5 text-[10.5px] font-semibold uppercase tracking-[0.16em]">Bärs</div>
              <Segmented label="Bärsätt" options={spec.carryModes.map((m) => ({ id: m, label: CARRY_MODE_LABEL[m] }))} value={mode} onChange={setMode} />
            </div>
          )}

          <label className="mt-6 flex cursor-pointer items-center justify-between gap-3">
            <span className="text-[10.5px] font-semibold uppercase tracking-[0.16em]">Visa måttlinjer</span>
            <span className="relative inline-flex">
              <input type="checkbox" checked={showDims} onChange={(e) => setShowDims(e.target.checked)} className="peer sr-only" />
              <span className="h-5 w-9 rounded-full bg-black/20 transition peer-checked:bg-black peer-focus-visible:ring-2 peer-focus-visible:ring-black/40" />
              <span className="absolute left-0.5 top-0.5 h-4 w-4 rounded-full bg-white transition peer-checked:translate-x-4" />
            </span>
          </label>

          <p className="mt-7 border-t border-black/10 pt-4 text-[11px] leading-[1.6] text-black/50">
            Modellen illustrerar väskans storlek i förhållande till en kropp och är skalenlig: 1 cm är 1 cm.{" "}
            {photoShown ? (
              <>Väskans form och utseende är hämtade från produktbilden och anpassade till de exakta måtten; detaljer kan avvika.</>
            ) : (
              <>
                Väskan visas som en generell {BAG_SHAPE_LABEL[spec.shape].toLowerCase()} och produktens utseende kan avvika.
              </>
            )}{" "}
            Handtag och rem är illustrerade och ingår inte i måtten.
          </p>
        </aside>
      </div>
    </div>
  );
}
