"use client";

import { useEffect, useRef, useState } from "react";

interface CampaignArtworkMotionProps {
  src: string;
  fit: "cover" | "contain";
  position: string;
}

export function CampaignArtworkMotion({ src, fit, position }: CampaignArtworkMotionProps) {
  const video = useRef<HTMLVideoElement>(null);
  const [visible, setVisible] = useState(false);
  const [allowed, setAllowed] = useState(false);
  const [pageVisible, setPageVisible] = useState(false);
  const [intersected, setIntersected] = useState(false);
  const [started, setStarted] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!video.current || typeof IntersectionObserver === "undefined") return;
    const preference = window.matchMedia("(prefers-reduced-motion: reduce)");
    const connection = (navigator as Navigator & { connection?: EventTarget & { saveData?: boolean } }).connection;
    const updateMotion = () => {
      const motionAllowed = !preference.matches && !connection?.saveData;
      setAllowed(motionAllowed);
      if (!motionAllowed) setStarted(false);
    };
    const updatePageVisibility = () => setPageVisible(!document.hidden);
    const observer = new IntersectionObserver(([entry]) => {
      setVisible(entry.isIntersecting);
      if (entry.isIntersecting) setIntersected(true);
    });

    updateMotion();
    updatePageVisibility();
    observer.observe(video.current);
    preference.addEventListener("change", updateMotion);
    connection?.addEventListener("change", updateMotion);
    document.addEventListener("visibilitychange", updatePageVisibility);

    return () => {
      observer.disconnect();
      preference.removeEventListener("change", updateMotion);
      connection?.removeEventListener("change", updateMotion);
      document.removeEventListener("visibilitychange", updatePageVisibility);
    };
  }, []);

  const videoSrc = intersected && allowed && !failed ? src : undefined;
  const shouldPlay = Boolean(videoSrc && visible && pageVisible);

  useEffect(() => {
    const element = video.current;
    if (!element) return;
    if (!shouldPlay) {
      element.pause();
      return;
    }
    let cancelled = false;
    element.play().catch(() => {
      if (!cancelled) setFailed(true);
    });
    return () => { cancelled = true; };
  }, [shouldPlay]);

  return (
    <video
      ref={video}
      src={videoSrc}
      muted
      loop
      playsInline
      disablePictureInPicture
      disableRemotePlayback
      preload="none"
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 h-full w-full"
      style={{ objectFit: fit, objectPosition: position, visibility: videoSrc && started ? "visible" : "hidden" }}
      onPlaying={() => setStarted(true)}
      onError={() => { if (videoSrc) setFailed(true); }}
    />
  );
}
