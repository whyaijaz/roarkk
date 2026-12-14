import React from 'react';
import { RoarkMark } from '../ui/RoarkBrand';
import type { AuthMode } from '../../utils/auth';

interface AuthShowcasePanelProps {
  mode: AuthMode;
}

export function AuthShowcasePanel({ mode }: AuthShowcasePanelProps) {
  return (
    <section
      aria-label="Roark platform overview"
      className="roark-obsidian-rim relative flex h-full w-full flex-col justify-between rounded-[22px] p-10 xl:p-12 text-white overflow-hidden select-none"
    >
      {/* Subtle architectural perspective linework echoing RoarkMark geometry */}
      <svg
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 h-full w-full opacity-[0.14]"
        viewBox="0 0 640 860"
        fill="none"
        preserveAspectRatio="xMidYMid slice"
      >
        <defs>
          <linearGradient id="roark-arch-ray" x1="0" y1="0" x2="640" y2="860" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#EBC262" stopOpacity="0.45" />
            <stop offset="55%" stopColor="#FFFFFF" stopOpacity="0.14" />
            <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
          </linearGradient>
          <radialGradient id="roark-arch-glow" cx="22%" cy="18%" r="65%">
            <stop offset="0%" stopColor="#EBC262" stopOpacity="0.16" />
            <stop offset="55%" stopColor="#3B82F6" stopOpacity="0.06" />
            <stop offset="100%" stopColor="#111318" stopOpacity="0" />
          </radialGradient>
        </defs>
        <rect width="640" height="860" fill="url(#roark-arch-glow)" />
        {/* Clean architectural facet hairlines */}
        <path d="M-40 240 L680 50" stroke="url(#roark-arch-ray)" strokeWidth="1" />
        <path d="M120 -40 L520 900" stroke="url(#roark-arch-ray)" strokeWidth="1" />
        <path d="M-40 590 L680 310" stroke="url(#roark-arch-ray)" strokeWidth="0.75" />
      </svg>

      {/* Top Brand Lockup */}
      <div className="relative flex items-center gap-3.5">
        <RoarkMark className="h-10 w-10 rounded-[13px]" />
        <span className="font-display text-[18px] font-bold tracking-[-0.025em] text-white whitespace-nowrap shrink-0">
          Roark
        </span>
      </div>

      {/* Classic Editorial Centerpiece */}
      <div className="relative my-auto max-w-[430px] space-y-6">
        <div
          aria-hidden="true"
          className="h-px w-12 bg-gradient-to-r from-[#EBC262] via-[#EBC262]/45 to-transparent"
        />
        <h2 className="font-display text-[34px] xl:text-[42px] font-semibold leading-[1.1] tracking-[-0.034em] text-white text-balance">
          {mode === 'signup'
            ? 'Built for roofing revenue teams.'
            : 'Every lost lead, recovered.'}
        </h2>
        <p className="text-[15.5px] leading-[1.68] text-[#9AA2B1] max-w-[370px]">
          AI voice and SMS follow-up, inspection scheduling, and field CRM sync in one calm
          command center.
        </p>
      </div>

      {/* Quiet Single-Line Footer */}
      <div className="relative flex items-center justify-between gap-4 border-t border-white/[0.08] pt-5 text-xs text-[#737B8B]">
        <span>Storm &amp; Insurance Roofing Operations</span>
        <span className="font-mono text-[11px] tracking-[0.04em] text-[#949CA9] whitespace-nowrap shrink-0">
          DFW · US
        </span>
      </div>
    </section>
  );
}
