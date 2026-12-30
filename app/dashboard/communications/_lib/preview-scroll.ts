export type PreviewScrollTarget = {
  scrollIntoView: (options?: ScrollIntoViewOptions) => void;
};

export function prefersReducedMotion(
  media?: { matches: boolean } | null
): boolean {
  if (media) return media.matches;
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return false;
  }
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export function previewScrollBehavior(
  reduceMotion = prefersReducedMotion()
): ScrollBehavior {
  return reduceMotion ? "auto" : "smooth";
}

export function shouldApplyPreviewScroll(
  requestedSeq: number,
  latestSeq: number
) {
  return requestedSeq === latestSeq;
}

export function nextPreviewScrollSeq(currentSeq: number) {
  return currentSeq + 1;
}

export function scrollPreviewSectionIntoView(
  element: PreviewScrollTarget | null | undefined,
  options?: { reduceMotion?: boolean }
) {
  if (!element) return false;
  element.scrollIntoView({
    behavior: previewScrollBehavior(
      options?.reduceMotion ?? prefersReducedMotion()
    ),
    block: "start",
  });
  return true;
}

export function consumePreviewScroll(options: {
  pendingSeq: number | null;
  latestSeq: number;
  target: PreviewScrollTarget | null | undefined;
  reduceMotion?: boolean;
}): { scrolled: boolean; pendingSeq: number | null } {
  if (options.pendingSeq == null) {
    return { scrolled: false, pendingSeq: null };
  }
  if (!shouldApplyPreviewScroll(options.pendingSeq, options.latestSeq)) {
    return { scrolled: false, pendingSeq: null };
  }
  if (!options.target) {
    return { scrolled: false, pendingSeq: options.pendingSeq };
  }
  scrollPreviewSectionIntoView(options.target, {
    reduceMotion: options.reduceMotion,
  });
  return { scrolled: true, pendingSeq: null };
}
