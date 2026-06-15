import React from "react";

/**
 * Top-level error boundary that renders a visible error screen instead of
 * letting React silently unmount the tree (which gives you a black screen).
 * Catches both render-phase errors and effect-phase errors that bubble up.
 */
export default class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { err: null, info: null };
  }
  static getDerivedStateFromError(err) {
    return { err };
  }
  componentDidCatch(err, info) {
    this.setState({ err, info });
    // Also log to console — visible via chrome://inspect when USB-debugging the APK
    // eslint-disable-next-line no-console
    console.error("[ErrorBoundary] React tree crashed:", err, info?.componentStack);
  }
  render() {
    if (!this.state.err) return this.props.children;
    const stack = String(this.state.err?.stack || this.state.err?.message || this.state.err);
    return (
      <div style={{
        background: "#0A0A0B", color: "#fff", minHeight: "100vh", padding: 24,
        fontFamily: "monospace", fontSize: 13, lineHeight: 1.5, overflow: "auto", wordBreak: "break-word",
      }}>
        <div style={{ color: "#f59e0b", fontWeight: "bold", letterSpacing: 2, textTransform: "uppercase", marginBottom: 8 }}>
          F150//TUNE — React tree crashed
        </div>
        <div style={{ color: "#71717a", fontSize: 11, marginBottom: 16 }}>
          Send this whole screen to the dev. Tap RELOAD below to try again.
        </div>
        <pre style={{ background: "#18181b", padding: 12, border: "1px solid #27272a",
                       whiteSpace: "pre-wrap", color: "#fca5a5", margin: 0 }}>{stack}</pre>
        {this.state.info?.componentStack && (
          <pre style={{ background: "#18181b", padding: 12, border: "1px solid #27272a",
                         whiteSpace: "pre-wrap", color: "#94a3b8", margin: "8px 0 0", fontSize: 11 }}>
            {this.state.info.componentStack}
          </pre>
        )}
        <div style={{ marginTop: 16 }}>
          <button onClick={() => window.location.reload()} style={{
            background: "#06B6D4", color: "#000", border: 0, padding: "10px 16px",
            fontFamily: "monospace", letterSpacing: 2, fontWeight: "bold", cursor: "pointer",
          }}>RELOAD</button>
        </div>
      </div>
    );
  }
}
