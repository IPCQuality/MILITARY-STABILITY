import { useEffect, useRef } from 'react';

export interface UseBodyScrollLockOptions {
  restoreScroll?: boolean;
}

let activeLockCount = 0;
let savedScrollY = 0;
let previousStyles: {
  htmlOverflow: string;
  htmlOverscrollBehavior: string;
  bodyOverflow: string;
  bodyPosition: string;
  bodyTop: string;
  bodyLeft: string;
  bodyRight: string;
  bodyWidth: string;
  bodyPaddingRight: string;
  bodyOverscrollBehavior: string;
} | null = null;

export function setDocumentScrollPosition(top: number) {
  const safeTop = Math.max(0, Math.round(top));
  if (typeof window !== 'undefined') {
    window.scrollTo({ top: safeTop, left: 0, behavior: 'auto' });
  }
  if (typeof document !== 'undefined') {
    document.documentElement.scrollTop = safeTop;
    document.body.scrollTop = safeTop;
  }
}

export function resetDocumentScrollPosition() {
  setDocumentScrollPosition(0);
}

export function getCurrentDocumentScrollY(): number {
  if (activeLockCount > 0) {
    return savedScrollY;
  }
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return 0;
  }
  return Math.max(
    0,
    window.scrollY ||
      window.pageYOffset ||
      document.documentElement.scrollTop ||
      document.body.scrollTop ||
      0
  );
}

function applyBodyScrollLock() {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;

  if (activeLockCount === 0) {
    const html = document.documentElement;
    const body = document.body;
    savedScrollY = window.scrollY || window.pageYOffset || 0;
    const scrollbarWidth = Math.max(0, window.innerWidth - html.clientWidth);

    previousStyles = {
      htmlOverflow: html.style.overflow,
      htmlOverscrollBehavior: html.style.overscrollBehavior,
      bodyOverflow: body.style.overflow,
      bodyPosition: body.style.position,
      bodyTop: body.style.top,
      bodyLeft: body.style.left,
      bodyRight: body.style.right,
      bodyWidth: body.style.width,
      bodyPaddingRight: body.style.paddingRight,
      bodyOverscrollBehavior: body.style.overscrollBehavior,
    };

    html.style.overflow = 'hidden';
    html.style.overscrollBehavior = 'none';
    body.style.overflow = 'hidden';
    body.style.overscrollBehavior = 'none';
    body.style.position = 'fixed';
    body.style.top = `-${savedScrollY}px`;
    body.style.left = '0';
    body.style.right = '0';
    body.style.width = '100%';
    if (scrollbarWidth > 0) {
      body.style.paddingRight = `${scrollbarWidth}px`;
    }
  }

  activeLockCount += 1;
}

function releaseBodyScrollLock(restoreScroll: boolean) {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  if (activeLockCount <= 0) return;

  activeLockCount -= 1;

  if (activeLockCount === 0 && previousStyles) {
    const html = document.documentElement;
    const body = document.body;

    html.style.overflow = previousStyles.htmlOverflow;
    html.style.overscrollBehavior = previousStyles.htmlOverscrollBehavior;
    body.style.overflow = previousStyles.bodyOverflow;
    body.style.position = previousStyles.bodyPosition;
    body.style.top = previousStyles.bodyTop;
    body.style.left = previousStyles.bodyLeft;
    body.style.right = previousStyles.bodyRight;
    body.style.width = previousStyles.bodyWidth;
    body.style.paddingRight = previousStyles.bodyPaddingRight;
    body.style.overscrollBehavior = previousStyles.bodyOverscrollBehavior;

    const restoreY = savedScrollY;
    previousStyles = null;
    if (restoreScroll) {
      window.scrollTo({ top: restoreY, left: 0, behavior: 'auto' });
    } else {
      resetDocumentScrollPosition();
    }
  }
}

export function useBodyScrollLock(
  locked: boolean,
  options: UseBodyScrollLockOptions = {}
) {
  const restoreScrollRef = useRef(options.restoreScroll ?? true);
  restoreScrollRef.current = options.restoreScroll ?? true;

  useEffect(() => {
    if (!locked) return;
    applyBodyScrollLock();
    return () => {
      releaseBodyScrollLock(restoreScrollRef.current);
    };
  }, [locked]);
}
