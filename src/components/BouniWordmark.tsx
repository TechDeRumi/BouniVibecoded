import React from 'react';

interface BouniWordmarkProps {
  compact?: boolean;
  onClick?: () => void;
}

const LETTERS: Array<{ char: string; colorClass: string }> = [
  { char: 'B', colorClass: 'text-[#4285F4] dark:text-[#8AB4F8]' },
  { char: 'o', colorClass: 'text-[#EA4335] dark:text-[#F28B82]' },
  { char: 'u', colorClass: 'text-[#FBBC05] dark:text-[#FDD663]' },
  { char: 'n', colorClass: 'text-[#4285F4] dark:text-[#8AB4F8]' },
  { char: 'i', colorClass: 'text-[#34A853] dark:text-[#81C995]' },
];

export const BouniWordmark: React.FC<BouniWordmarkProps> = ({ compact = false, onClick }) => {
  const inner = (
    <div className={`inline-flex flex-col items-center select-none ${compact ? 'gap-2' : 'gap-3'}`}>
      <img
        src="/assets/aistudio/ChatGPT_Image_Aug_22__2026__10_16_56_AM_66c079ad.png"
        alt="Bouni mascot"
        referrerPolicy="no-referrer"
        className={`${
          compact ? 'h-12' : 'h-16 sm:h-20'
        } w-auto object-contain rounded-2xl bg-white p-1 transition-transform duration-200 hover:scale-[1.03]`}
      />
      <h1
        aria-label="Bouni"
        className={`font-display font-semibold tracking-[-0.04em] leading-none flex items-baseline ${
          compact ? 'text-[44px] sm:text-[52px]' : 'text-[58px] sm:text-[74px] md:text-[84px]'
        }`}
      >
        {LETTERS.map((l, idx) => (
          <span key={`${l.char}_${idx}`} className={l.colorClass}>
            {l.char}
          </span>
        ))}
      </h1>
    </div>
  );

  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        className="focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1a73e8] rounded-2xl cursor-pointer"
        aria-label="Bouni home"
      >
        {inner}
      </button>
    );
  }

  return inner;
};
