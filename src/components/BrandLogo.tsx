import React, { useState } from 'react';

export const OFFICIAL_LOGO_URL = '/assets/aistudio/media_1795951324621_71d715f8_2007a2d5.jpg';
export const OFFICIAL_MARK_URL = '/assets/brand/cap-savoir-mark.png';

interface BrandLogoProps {
  variant?: 'full' | 'compact' | 'mark';
  size?: 'sm' | 'md' | 'lg';
  schoolName?: string;
  subtitle?: string;
  className?: string;
}

const FULL_WIDTH_MAP: Record<NonNullable<BrandLogoProps['size']>, string> = {
  sm: 'w-36 sm:w-40',
  md: 'w-44 sm:w-48',
  lg: 'w-52 sm:w-60',
};

export function BrandLogo({
  variant = 'full',
  size = 'md',
  schoolName = 'CAP SAVOIR',
  subtitle = 'MANAGER',
  className = '',
}: BrandLogoProps) {
  const [imgFailed, setImgFailed] = useState(false);

  if (variant === 'mark') {
    const dim = size === 'sm' ? 'w-8 h-8' : size === 'lg' ? 'w-12 h-12' : 'w-9 h-9';
    return (
      <span
        className={`${dim} rounded-xl bg-white border border-slate-200/90 inline-flex items-center justify-center p-1 shrink-0 shadow-2xs ${className}`}
      >
        {!imgFailed ? (
          <img
            src={OFFICIAL_MARK_URL}
            alt={schoolName}
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
            className="w-full h-full object-contain"
          />
        ) : (
          <span className="font-extrabold text-xs text-[#172B46]">CS</span>
        )}
      </span>
    );
  }

  if (variant === 'compact') {
    const iconDim = size === 'sm' ? 'w-8 h-8' : size === 'lg' ? 'w-11 h-11' : 'w-9 h-9';
    const customName = schoolName.trim();
    const isDefaultBrand = !customName || customName.toUpperCase() === 'CAP SAVOIR';

    return (
      <div className={`inline-flex items-center gap-2.5 min-w-0 ${className}`}>
        <span
          className={`${iconDim} rounded-xl bg-white border border-slate-200/90 inline-flex items-center justify-center p-1 shrink-0 shadow-2xs`}
        >
          {!imgFailed ? (
            <img
              src={OFFICIAL_MARK_URL}
              alt={schoolName}
              referrerPolicy="no-referrer"
              onError={() => setImgFailed(true)}
              className="w-full h-full object-contain"
            />
          ) : (
            <span className="font-extrabold text-xs text-[#172B46]">CS</span>
          )}
        </span>
        <div className="min-w-0 leading-tight">
          <div className="text-xs sm:text-sm font-extrabold tracking-tight truncate">
            {isDefaultBrand ? (
              <>
                <span className="text-[#172B46]">CAP </span>
                <span className="text-[#F28A45]">SAVOIR</span>
              </>
            ) : (
              <span className="text-[#172B46]">{customName}</span>
            )}
          </div>
          {subtitle && (
            <div className="text-[10px] font-bold tracking-wider uppercase text-slate-500 truncate">
              {subtitle}
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className={`inline-flex items-center min-w-0 ${className}`}>
      {!imgFailed ? (
        <div className={`${FULL_WIDTH_MAP[size]} aspect-[4/1] overflow-hidden shrink-0`}>
          <img
            src={OFFICIAL_LOGO_URL}
            alt={schoolName}
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
            className="w-full h-full object-cover object-[50%_44%] mix-blend-multiply select-none"
          />
        </div>
      ) : (
        <div className="min-w-0 leading-tight">
          <div className="text-sm font-extrabold tracking-tight">
            <span className="text-[#172B46]">CAP </span>
            <span className="text-[#F28A45]">SAVOIR</span>
          </div>
          {subtitle && (
            <div className="text-[10px] font-semibold text-slate-500 uppercase tracking-wider">
              {subtitle}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
