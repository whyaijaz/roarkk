import React, { useId } from 'react';
import { cn } from '../../utils/cn';

export function RoarkMark({ className }: { className?: string }) {
  const uid = useId().replace(/:/g, '');
  const ulId = `${uid}-facet-ul`;
  const urId = `${uid}-facet-ur`;
  const llId = `${uid}-facet-ll`;
  const lrId = `${uid}-facet-lr`;
  const goldId = `${uid}-gold-kintsugi`;

  return (
    <div
      className={cn(
        'relative flex h-11 w-11 items-center justify-center rounded-[15px] bg-gradient-to-br from-[#FDFBF5] via-[#F6F0DE] to-[#ECE2C6] border border-white/80 shadow-[inset_0_1px_0_rgba(255,255,255,0.95),inset_0_-1px_1px_rgba(120,96,48,0.12),0_10px_24px_-6px_rgba(0,0,0,0.65),0_0_0_1px_rgba(245,240,225,0.18)]',
        className,
      )}
    >
      <svg
        width="30"
        height="30"
        viewBox="0 0 100 100"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
      >
        <defs>
          <linearGradient id={ulId} x1="18" y1="18" x2="54" y2="58" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#141518" />
            <stop offset="100%" stopColor="#090A0C" />
          </linearGradient>
          <linearGradient id={urId} x1="50" y1="16" x2="86" y2="52" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#3B3D42" />
            <stop offset="100%" stopColor="#26282C" />
          </linearGradient>
          <linearGradient id={llId} x1="14" y1="53" x2="52" y2="86" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#232529" />
            <stop offset="100%" stopColor="#18191C" />
          </linearGradient>
          <linearGradient id={lrId} x1="56" y1="40" x2="84" y2="79" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#34363B" />
            <stop offset="100%" stopColor="#2B2D31" />
          </linearGradient>
          <linearGradient id={goldId} x1="20" y1="22" x2="80" y2="78" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#F5D372" />
            <stop offset="38%" stopColor="#FBE594" />
            <stop offset="70%" stopColor="#D79E36" />
            <stop offset="100%" stopColor="#EBC262" />
          </linearGradient>
        </defs>

        {/* Upper-left obsidian facet */}
        <path
          d="M49 14 L12 53 L28 54 L36 57 L53 58 L51 47 L53 38 L50 26 Z"
          fill={`url(#${ulId})`}
        />
        {/* Upper-right charcoal facet */}
        <path
          d="M49 14 L86 35 L55 58 L53 47 L55 38 L52 26 Z"
          fill={`url(#${urId})`}
        />
        {/* Lower-left faceted wing */}
        <path
          d="M12 53 L28 55 L36 58 L53 59 L42 87 Z"
          fill={`url(#${llId})`}
        />
        {/* Lower-right folded wing */}
        <path
          d="M86 35 L75 80 L55 62 L55 59 Z"
          fill={`url(#${lrId})`}
        />

        {/* Kintsugi brushed gold seams */}
        <path
          d="M49 14 L52 26 L55 38 L53 47 L55.5 57.5 L86 35 L57 60 L42 87 L52.5 60.5 L35.5 59 L27.5 56 L12 53 L28 54 L36 56.5 L52 57.5 L50 47 L52.5 38 L49.5 26 Z"
          fill={`url(#${goldId})`}
        />
      </svg>
    </div>
  );
}

const AVATAR_PALETTES: Record<string, { bg: string; fg: string; accent: string }> = {
  zoia: { bg: '#E6EFFC', fg: '#1E293B', accent: '#3B82F6' },
  derek: { bg: '#E8F5EE', fg: '#14532D', accent: '#16A34A' },
  hannah: { bg: '#EFEBF9', fg: '#3B0764', accent: '#7C3AED' },
  mateo: { bg: '#FAF4E1', fg: '#78350F', accent: '#D97706' },
};

export function ProfileAvatar({
  name,
  avatarId = 'zoia',
  size = 'md',
}: {
  name: string;
  avatarId?: string;
  size?: 'sm' | 'md' | 'lg';
}) {
  const palette = AVATAR_PALETTES[avatarId] ?? AVATAR_PALETTES.zoia;
  const initials = name
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('');

  const sizeClass =
    size === 'sm'
      ? 'h-8 w-8 text-xs'
      : size === 'lg'
        ? 'h-14 w-14 text-base'
        : 'h-9 w-9 text-xs';

  return (
    <div
      style={{ backgroundColor: palette.bg, color: palette.fg }}
      className={cn(
        'relative inline-flex shrink-0 items-center justify-center rounded-full font-display font-bold tracking-tight border border-black/5 select-none',
        sizeClass,
      )}
      aria-hidden="true"
    >
      <span>{initials || 'RM'}</span>
      <span
        style={{ backgroundColor: palette.accent }}
        className="absolute bottom-0 right-0 h-2.5 w-2.5 rounded-full ring-2 ring-white"
      />
    </div>
  );
}

export function LeadAvatar({ name, color }: { name: string; color: string }) {
  const initials = name
    .replace('&', ' ')
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? '')
    .join('');

  return (
    <div
      style={{ backgroundColor: `${color}1A`, color }}
      className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[11px] font-bold tracking-tight border border-black/5"
      aria-hidden="true"
    >
      {initials || 'LD'}
    </div>
  );
}
