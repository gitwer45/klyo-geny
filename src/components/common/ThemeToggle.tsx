import { Moon, Sun } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useTheme } from '../../hooks/useTheme';

const EASE = [0.16, 1, 0.3, 1] as const;

export function ThemeToggle({
  showLabel = false,
  className = '',
}: {
  showLabel?: boolean;
  className?: string;
}) {
  const { isDark, toggleTheme } = useTheme();
  const label = isDark ? 'Mode clair' : 'Mode sombre';

  return (
    <motion.button
      type="button"
      onClick={toggleTheme}
      whileTap={{ scale: 0.94 }}
      aria-label={isDark ? 'Passer en mode clair' : 'Passer en mode sombre'}
      title={isDark ? 'Passer en mode clair' : 'Passer en mode sombre'}
      className={`inline-flex items-center justify-center gap-2 min-h-[38px] ${
        showLabel ? 'px-3.5' : 'w-[38px] min-w-[38px] px-0'
      } rounded-xl border border-slate-200 dark:border-slate-700/90 bg-white dark:bg-[#152036] hover:bg-slate-50 dark:hover:bg-[#1D2B48] text-[#0B1F3A] dark:text-slate-100 text-xs font-semibold transition-colors shrink-0 whitespace-nowrap ${className}`}
    >
      <AnimatePresence mode="wait" initial={false}>
        {isDark ? (
          <motion.span
            key="sun"
            initial={{ rotate: -65, scale: 0.65, opacity: 0 }}
            animate={{ rotate: 0, scale: 1, opacity: 1 }}
            exit={{ rotate: 65, scale: 0.65, opacity: 0 }}
            transition={{ duration: 0.18, ease: EASE }}
            className="inline-flex items-center justify-center text-amber-400"
          >
            <Sun className="w-4 h-4" aria-hidden="true" />
          </motion.span>
        ) : (
          <motion.span
            key="moon"
            initial={{ rotate: 65, scale: 0.65, opacity: 0 }}
            animate={{ rotate: 0, scale: 1, opacity: 1 }}
            exit={{ rotate: -65, scale: 0.65, opacity: 0 }}
            transition={{ duration: 0.18, ease: EASE }}
            className="inline-flex items-center justify-center text-[#0B1F3A]"
          >
            <Moon className="w-4 h-4" aria-hidden="true" />
          </motion.span>
        )}
      </AnimatePresence>
      {showLabel && <span>{label}</span>}
    </motion.button>
  );
}
