import React from "react";
import ReactDOM from "react-dom/client";
import App, { ConfirmHost } from "./App.jsx";

/**
 * Imported before App on purpose: `sentry.js` calls `Sentry.init` as it loads,
 * and an error thrown while App's module graph is still evaluating is exactly
 * the kind worth catching.
 */
import { Sentry } from "./sentry.js";

/**
 * What a crash looks like.
 *
 * There was no error boundary at all, so anything thrown during render left a
 * white page: no message, no way back, and nothing to tell a teacher except
 * "it stopped working". The boundary is worth having whether or not reporting
 * is configured — most of the value here is the reload button, not the report.
 *
 * The wording is read straight from `localStorage`, not from the app's `t()`.
 * By the time this renders the tree has already failed once, and a fallback
 * that depends on application state is a fallback that can fail the same way.
 * `ec-lang` is where the language picker stores its choice.
 */
const CRASH_TEXT = {
  en: {
    title: "Something went wrong",
    body: "The page could not be displayed. Your data has not been changed. Reloading usually fixes it.",
    action: "Reload the page",
  },
  ur: {
    title: "کچھ غلط ہو گیا",
    body: "صفحہ دکھایا نہیں جا سکا۔ آپ کے ڈیٹا میں کوئی تبدیلی نہیں ہوئی۔ عام طور پر صفحہ دوبارہ لوڈ کرنے سے مسئلہ حل ہو جاتا ہے۔",
    action: "صفحہ دوبارہ لوڈ کریں",
  },
};

const CrashScreen = () => {
  let lang = "en";
  try {
    if (localStorage.getItem("ec-lang") === "ur") lang = "ur";
  } catch {
    // Private mode, or storage disabled. English it is.
  }

  const text = CRASH_TEXT[lang];

  return (
    <div
      dir={lang === "ur" ? "rtl" : "ltr"}
      style={{
        minHeight: "100vh",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: 24,
        fontFamily: "system-ui, sans-serif",
        background: "#F8FAF9",
        color: "#1B4332",
      }}
    >
      <div style={{ maxWidth: 420, textAlign: "center" }}>
        <h1 style={{ fontSize: 20, fontWeight: 700, margin: "0 0 12px" }}>{text.title}</h1>
        <p style={{ fontSize: 15, lineHeight: 1.6, margin: "0 0 20px", color: "#52796F" }}>
          {text.body}
        </p>
        <button
          type="button"
          onClick={() => window.location.reload()}
          style={{
            padding: "10px 20px",
            fontSize: 15,
            fontWeight: 600,
            color: "#FFFFFF",
            background: "#1B4332",
            border: "none",
            borderRadius: 8,
            cursor: "pointer",
          }}
        >
          {text.action}
        </button>
      </div>
    </div>
  );
};

ReactDOM.createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    <Sentry.ErrorBoundary fallback={<CrashScreen />}>
      <App />
      {/*
        Mounted here rather than inside App because App returns a different
        screen down each of its fifteen branches, and a confirmation has to
        survive whichever one is on screen.
      */}
      <ConfirmHost />
    </Sentry.ErrorBoundary>
  </React.StrictMode>
);
