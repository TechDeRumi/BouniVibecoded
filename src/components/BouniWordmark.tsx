import React from 'react';

interface BouniWordmarkProps {
  compact?: boolean;
  onClick?: () => void;
}

export const BouniWordmark: React.FC<BouniWordmarkProps> = ({ compact = false, onClick }) => {
  const inner = (
    <div className={`inline-flex flex-col items-center select-none ${compact ? 'gap-2.5' : 'gap-3.5'}`}>
      <img
        src="/bouni-icon.png"
        alt="Bouni"
        referrerPolicy="no-referrer"
        className={`${
          compact ? 'h-14 w-14' : 'h-20 w-20 sm:h-24 sm:w-24'
        } object-contain rounded-2xl bg-white transition-transform duration-200 hover:scale-[1.03]`}
      />
      <h1
        aria-label="Bouni"
        className={`font-display font-bold tracking-[-0.04em] leading-none flex items-baseline text-[#030B21] dark:text-white ${
          compact ? 'text-[42px] sm:text-[48px]' : 'text-[56px] sm:text-[70px] md:text-[78px]'
        }`}
      >
        <span>Boun</span>
        <span className="relative inline-block">
          <span>ı</span>
          <span
            aria-hidden="true"
            className={`absolute left-1/2 -translate-x-1/2 rounded-full bg-gradient-to-b from-[#00D4FF] to-[#0055FF] ${
              compact ? 'top-[0.06em] w-[0.22em] h-[0.22em]' : 'top-[0.06em] w-[0.22em] h-[0.22em]'
            }`}
          />
        </span>
      </h1>
    </div>
  );

  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        className="focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0088FF] rounded-2xl cursor-pointer"
        aria-label="Bouni home"
      >
        {inner}
      </button>
    );
  }

  return inner;
};
