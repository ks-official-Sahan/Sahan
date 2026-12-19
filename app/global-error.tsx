"use client";

// Replaces the root layout when it fails, so it cannot use the app's CSS,
// fonts or providers. It uses system colours, which follow light and dark.
export default function GlobalError({ retry }: { retry: () => void }) {
  return (
    <html lang="en" style={{ colorScheme: "light dark" }}>
      <head>
        <meta name="robots" content="noindex" />
        <title>Something went wrong</title>
        <style>{`
          .global-error-retry:focus-visible { outline: 2px solid Highlight; outline-offset: 2px; }
        `}</style>
      </head>
      <body
        style={{
          margin: 0,
          minHeight: "100dvh",
          display: "grid",
          placeItems: "center",
          padding: "1rem",
          fontFamily: "system-ui, sans-serif",
          background: "Canvas",
          color: "CanvasText",
        }}
      >
        <main style={{ maxWidth: "28rem", textAlign: "center" }}>
          <h1 style={{ fontSize: "1.5rem", fontWeight: 600, margin: "0 0 0.5rem" }}>Something went wrong</h1>
          <p style={{ margin: "0 0 1.5rem" }}>This page could not be loaded. Try again in a moment.</p>
          <button
            type="button"
            onClick={() => retry()}
            className="global-error-retry"
            style={{
              minHeight: "44px",
              padding: "0 1.5rem",
              borderRadius: "9999px",
              border: "1px solid ButtonText",
              background: "ButtonFace",
              color: "ButtonText",
              font: "inherit",
              fontWeight: 600,
              cursor: "pointer",
            }}
          >
            Try again
          </button>
        </main>
      </body>
    </html>
  );
}
