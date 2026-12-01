"use client";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";

export default function Hero() {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [isVideoLoaded, setIsVideoLoaded] = useState(false);
  const [hasError, setHasError] = useState(false);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;

    // Force DOM muted properties (fixes React hydration autoplay bug)
    video.muted = true;
    video.defaultMuted = true;

    const attemptPlay = () => {
      const playPromise = video.play();
      if (playPromise !== undefined) {
        playPromise.catch((err) => {
          // AbortError is normal when the browser pauses video-only media for power saving
          // or when the tab is backgrounded (https://goo.gl/LdLk22). NotAllowedError is normal before interaction.
          if (err?.name !== "AbortError" && err?.name !== "NotAllowedError") {
            console.debug("Hero video autoplay postponed:", err);
          }
        });
      }
    };

    // Attempt playback once ready (and reveal immediately if already buffered pre-hydration)
    if (video.readyState >= 2) {
      setIsVideoLoaded(true);
      attemptPlay();
    } else {
      video.addEventListener("canplay", attemptPlay, { once: true });
    }

    // Resume when tab becomes visible again
    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible" && video.paused) {
        attemptPlay();
      }
    };

    // Listen for early user interaction to trigger playback if autoplay was restricted
    const handleUserInteraction = () => {
      if (video.paused) {
        attemptPlay();
      }
      cleanupInteractionListeners();
    };

    const cleanupInteractionListeners = () => {
      window.removeEventListener("touchstart", handleUserInteraction);
      window.removeEventListener("pointerdown", handleUserInteraction);
      window.removeEventListener("scroll", handleUserInteraction);
    };

    document.addEventListener("visibilitychange", handleVisibilityChange);
    window.addEventListener("touchstart", handleUserInteraction, { passive: true });
    window.addEventListener("pointerdown", handleUserInteraction, { passive: true });
    window.addEventListener("scroll", handleUserInteraction, { passive: true });

    return () => {
      video.removeEventListener("canplay", attemptPlay);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      cleanupInteractionListeners();
    };
  }, []);

  return (
    <section
      id="home"
      className="relative min-h-screen overflow-hidden bg-white"
    >
      {/* Background Media Container */}
      <div className="absolute inset-0 bg-slate-100">
        {/* Instant first-frame poster while video buffers or if playback errors */}
        <Image
          src="/images/cell-division-poster.webp"
          alt=""
          aria-hidden="true"
          fill
          priority
          unoptimized
          className="object-cover"
        />

        {/* Video Element with Autoplay Resilience */}
        {!hasError && (
          <video
            ref={videoRef}
            src="/videos/cell-division.mp4"
            poster="/images/cell-division-poster.webp"
            autoPlay
            muted
            loop
            playsInline
            preload="auto"
            disablePictureInPicture
            disableRemotePlayback
            onLoadedData={() => setIsVideoLoaded(true)}
            onCanPlay={() => setIsVideoLoaded(true)}
            onPlaying={() => setIsVideoLoaded(true)}
            onError={() => {
              setHasError(true);
            }}
            className={`absolute inset-0 h-full w-full object-cover transition-opacity duration-200 ${
              isVideoLoaded ? "opacity-100" : "opacity-0"
            }`}
          />
        )}

        {/* Soft readability overlay */}
        <div className="absolute inset-0 bg-gradient-to-r from-white via-white/90 to-white/10" />

        {/* Very subtle bottom fade */}
        <div className="absolute inset-x-0 bottom-0 h-24 bg-gradient-to-t from-white/40 to-transparent" />
      </div>

      {/* Hero content */}
      <div className="relative z-10 mx-auto flex min-h-screen max-w-7xl items-center px-6 pb-16 pt-32 lg:px-8">
        <div className="max-w-2xl">

          {/* Eyebrow */}
          <div className="mb-7 inline-flex items-center gap-2 rounded-full border border-slate-200 bg-white/70 px-4 py-2 backdrop-blur-sm">
            <span className="h-1.5 w-1.5 rounded-full bg-slate-700" />

            <span className="text-xs font-semibold uppercase tracking-[0.18em] text-slate-600">
              Advancing Cellular Research
            </span>
          </div>

          {/* Main heading */}
          <h1 className="select-none text-5xl font-bold leading-[1.05] tracking-tight text-slate-950 sm:text-6xl lg:text-7xl">
            Where cellular science meets innovation.
          </h1>

          {/* Description */}
          <p className="mt-7 max-w-xl select-none text-base leading-7 text-slate-600 sm:text-lg">
            Empowering researchers with reliable, research-focused solutions
            designed to accelerate discovery and advance the future of
            biotechnology.
          </p>

          {/* CTA buttons */}
          <div className="mt-9 flex flex-col gap-3 sm:flex-row">
            <Link
              href="/dashboard/kits"
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-slate-950 px-6 py-3.5 text-sm font-semibold text-white shadow-lg shadow-slate-900/10 transition-all hover:-translate-y-0.5 hover:bg-slate-800"
            >
              Explore Research Kits
              <span>→</span>
            </Link>
          </div>

        </div>
      </div>
    </section>
  );
}
