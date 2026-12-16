/**
 * Homepage "How it works" video, placed directly under the hero.
 * Plays only when the visitor presses play: native controls, no autoplay.
 * Captions are burned into the video, so the caption track is off by default
 * (still available from the player menu) to avoid showing them twice.
 */
export function HomepageVideo() {
  return (
    <section
      id="how-it-works-video"
      aria-labelledby="how-it-works-video-heading"
      className="border-t border-border bg-background"
    >
      <div className="mx-auto max-w-5xl px-4 py-14 sm:px-6">
        <p className="text-center text-sm font-medium tracking-wide text-secondary">How it works</p>
        <h2
          id="how-it-works-video-heading"
          className="mt-2 text-center font-display text-3xl font-semibold tracking-tight"
        >
          See how the house file works in about a minute.
        </h2>
        <div className="mx-auto mt-8 max-w-4xl overflow-hidden rounded-xl bg-ink shadow-[var(--shadow-border)]">
          <video
            className="block aspect-video h-auto w-full"
            width={1280}
            height={720}
            controls
            playsInline
            preload="metadata"
            poster="/videos/how-it-works-poster.webp"
            aria-label="How PlanitService works (video, about 1 minute 15 seconds)"
          >
            <source src="/videos/how-it-works.mp4" type="video/mp4" />
            <track
              kind="captions"
              src="/videos/how-it-works.vtt"
              srcLang="en"
              label="English"
            />
            Your browser does not support embedded video.{" "}
            <a href="/videos/how-it-works.mp4">Download the How it works video</a>.
          </video>
        </div>
      </div>
    </section>
  );
}
