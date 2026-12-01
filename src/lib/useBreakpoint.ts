import { useEffect, useState } from 'react';

export type AppBreakpoint = 'XS' | 'S' | 'M' | 'L' | 'XL' | 'XXL' | 'XXXL';

export function getBreakpointFromWidth(width: number): AppBreakpoint {
  if (width < 360) return 'XS';
  if (width < 600) return 'S';
  if (width < 840) return 'M';
  if (width < 1024) return 'L';
  if (width < 1280) return 'XL';
  if (width < 1440) return 'XXL';
  return 'XXXL';
}

export function useBreakpoint() {
  const [size, setSize] = useState<{
    width: number;
    height: number;
    breakpoint: AppBreakpoint;
    isLandscape: boolean;
  }>(() => {
    if (typeof window === 'undefined') {
      return { width: 1280, height: 800, breakpoint: 'XXL', isLandscape: true };
    }
    const w = window.innerWidth;
    const h = window.innerHeight;
    return {
      width: w,
      height: h,
      breakpoint: getBreakpointFromWidth(w),
      isLandscape: w > h,
    };
  });

  useEffect(() => {
    function handleResize() {
      const w = window.innerWidth;
      const h = window.innerHeight;
      setSize({
        width: w,
        height: h,
        breakpoint: getBreakpointFromWidth(w),
        isLandscape: w > h,
      });
    }
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  const isPhone = size.breakpoint === 'XS' || size.breakpoint === 'S';
  const isMedium = size.breakpoint === 'M';
  const isTabletOrAbove = !isPhone;
  const isDesktop =
    size.breakpoint === 'XL' ||
    size.breakpoint === 'XXL' ||
    size.breakpoint === 'XXXL';

  return {
    ...size,
    isPhone,
    isMedium,
    isTabletOrAbove,
    isDesktop,
  };
}
