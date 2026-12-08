import { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import { ChevronRight } from 'lucide-react';
import { audioEngine } from '../game/audioEngine.ts';

interface CinematicIntroProps {
  onComplete: () => void;
}

export function CinematicIntro({ onComplete }: CinematicIntroProps) {
  const [stage, setStage] = useState<'STUDIO' | 'TITLE'>('STUDIO');

  useEffect(() => {
    audioEngine.playIntroCue();
    const t1 = window.setTimeout(() => setStage('TITLE'), 1800);
    const t2 = window.setTimeout(() => onComplete(), 5800);

    const onKey = (e: KeyboardEvent) => {
      if (e.code === 'Enter' || e.code === 'Space' || e.code === 'Escape') {
        onComplete();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
      window.removeEventListener('keydown', onKey);
    };
  }, [onComplete]);

  return (
    <div className="absolute inset-0 z-30 flex flex-col items-center justify-center bg-[#070B12]/72 px-6 text-center select-none">
      {/* Golden & Electric-Blue Ambient Vignette */}
      <div
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            'radial-gradient(circle at 35% 40%, rgba(245,158,11,0.16), transparent 48%), radial-gradient(circle at 68% 60%, rgba(56,189,248,0.18), transparent 52%)',
        }}
      />

      <motion.div
        initial={{ opacity: 0, scale: 0.94 }}
        animate={{ opacity: 1, scale: 1 }}
        transition={{ duration: 0.8, ease: [0.16, 1, 0.3, 1] }}
        className="relative z-10 flex flex-col items-center max-w-2xl"
      >
        {/* Bespoke Tactical Emblem SVG */}
        <svg
          width="96"
          height="96"
          viewBox="0 0 96 96"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          className="mb-6"
          aria-hidden="true"
        >
          <polygon
            points="48,6 86,27 86,69 48,90 10,69 10,27"
            stroke="#38BDF8"
            strokeWidth="2.5"
            fill="rgba(15,23,42,0.85)"
          />
          <polygon
            points="48,16 76,32 76,64 48,80 20,64 20,32"
            stroke="#F59E0B"
            strokeWidth="1.75"
            fill="none"
          />
          <path d="M48 22L60 56L48 48L36 56L48 22Z" fill="#F59E0B" />
          <path d="M48 48L62 66H34L48 48Z" fill="#38BDF8" />
        </svg>

        {stage === 'STUDIO' ? (
          <motion.div
            key="studio"
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.5 }}
            className="space-y-2"
          >
            <p className="text-xs tracking-[0.36em] text-amber-400 font-semibold uppercase">
              Created By
            </p>
            <h2
              className="text-3xl sm:text-5xl font-extrabold tracking-[0.18em] text-slate-100"
              style={{ fontFamily: "'Barlow Condensed', sans-serif" }}
            >
              PRITAM DOLUI
            </h2>
          </motion.div>
        ) : (
          <motion.div
            key="title"
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.7, ease: [0.16, 1, 0.3, 1] }}
            className="space-y-3"
          >
            <p className="text-xs tracking-[0.34em] text-sky-400 font-semibold uppercase">
              Created By Pritam Dolui
            </p>
            <h1
              className="text-5xl sm:text-7xl font-extrabold tracking-[0.14em] text-transparent bg-clip-text bg-gradient-to-r from-amber-400 via-slate-100 to-sky-400"
              style={{ fontFamily: "'Barlow Condensed', sans-serif" }}
            >
              SHADOW STRIKE
            </h1>
            <p
              className="text-lg sm:text-2xl font-bold tracking-[0.38em] text-amber-400"
              style={{ fontFamily: "'Barlow Condensed', sans-serif" }}
            >
              BATTLE ROYALE
            </p>
            <p className="pt-2 text-xs sm:text-sm tracking-[0.26em] text-slate-300 font-medium">
              ENTER THE SHADOW. RULE THE BATTLE.
            </p>
          </motion.div>
        )}
      </motion.div>

      <button
        type="button"
        onClick={() => {
          audioEngine.playUiClick();
          onComplete();
        }}
        className="absolute bottom-8 right-8 z-20 flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#0F172A]/95 border border-sky-500/40 text-xs font-semibold tracking-wider text-sky-300 hover:bg-sky-500/20 hover:text-white transition-colors whitespace-nowrap"
      >
        <span>Skip Intro</span>
        <ChevronRight className="w-4 h-4" />
      </button>
    </div>
  );
}
