import type { GenyOperatorId } from '../../shared/types';

export function KlyoLogo({
  size = 'md',
  showTagline = false,
}: {
  size?: 'sm' | 'md' | 'lg';
  showTagline?: boolean;
}) {
  const iconDim = size === 'sm' ? 'w-7 h-7' : size === 'lg' ? 'w-10 h-10' : 'w-8 h-8';
  const textSize = size === 'sm' ? 'text-base' : size === 'lg' ? 'text-2xl' : 'text-[17px]';

  return (
    <div className="inline-flex items-center gap-2.5 shrink-0">
      <svg
        viewBox="0 0 36 36"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className={`${iconDim} shrink-0 drop-shadow-[0_2px_6px_rgba(11,31,58,0.22)]`}
        aria-hidden="true"
      >
        <defs>
          <linearGradient id="klyoBrandBg" x1="0" y1="0" x2="36" y2="36" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#0B1F3A" />
            <stop offset="100%" stopColor="#1D4ED8" />
          </linearGradient>
        </defs>
        <rect width="36" height="36" rx="9" fill="url(#klyoBrandBg)" />
        <rect x="0.5" y="0.5" width="35" height="35" rx="8.5" stroke="rgba(255,255,255,0.16)" />
        <path
          d="M10.5 9.5H14.5V16.9L21.1 9.5H26.2L18.8 17.6L26.5 26.5H21.3L14.5 18.6V26.5H10.5V9.5Z"
          fill="#FFFFFF"
        />
        <path d="M23.6 9.5H26.6L23.6 12.8V9.5Z" fill="#93C5FD" />
      </svg>
      <div className="leading-none">
        <span className={`font-display font-bold tracking-tight text-[#0B1F3A] dark:text-white block ${textSize}`}>
          KLYO
        </span>
        {showTagline && (
          <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 block mt-0.5">
            Distribution VPN
          </span>
        )}
      </div>
    </div>
  );
}

export function OperatorMark({
  operator,
  size = 'sm',
}: {
  operator: GenyOperatorId | string;
  size?: 'sm' | 'md';
}) {
  const op = operator.toLowerCase();
  const dim = size === 'md' ? 'w-7 h-7' : 'w-5 h-5';

  if (op === 'mtn') {
    return (
      <svg
        viewBox="0 0 28 28"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className={`${dim} shrink-0`}
        aria-hidden="true"
      >
        <rect width="28" height="28" rx="7" fill="#FACC15" />
        <rect x="0.5" y="0.5" width="27" height="27" rx="6.5" stroke="rgba(11,31,58,0.12)" />
        <ellipse cx="14" cy="14" rx="10" ry="6.2" stroke="#0B1F3A" strokeWidth="1.55" />
        <path
          d="M9.2 16.5V11.5L11.6 14.8L14 11.5L16.4 14.8L18.8 11.5V16.5"
          stroke="#0B1F3A"
          strokeWidth="1.65"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    );
  }

  return (
    <svg
      viewBox="0 0 28 28"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={`${dim} shrink-0`}
      aria-hidden="true"
    >
      <rect width="28" height="28" rx="7" fill="#EA580C" />
      <rect x="0.5" y="0.5" width="27" height="27" rx="6.5" stroke="rgba(11,31,58,0.08)" />
      <rect x="6" y="18.2" width="16" height="3.2" rx="1" fill="#FFFFFF" />
      <circle cx="14" cy="11.4" r="4.1" stroke="#FFFFFF" strokeWidth="2.1" />
    </svg>
  );
}

export function OperatorLabel({ operator }: { operator: GenyOperatorId | string }) {
  const op = operator.toLowerCase();
  const name = op === 'mtn' ? 'MTN MoMo' : op === 'orange' ? 'Orange Money' : operator.toUpperCase();
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-800 dark:text-slate-200 whitespace-nowrap">
      <OperatorMark operator={op} size="sm" />
      <span>{name}</span>
    </span>
  );
}
