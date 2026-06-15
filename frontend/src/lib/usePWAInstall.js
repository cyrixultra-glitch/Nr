import { useEffect, useState, useCallback } from "react";

/**
 * usePWAInstall — captures the deferred `beforeinstallprompt` event and lets the
 * caller trigger it on demand. Also tracks whether the app is already running
 * in standalone (installed) mode so the UI can hide the prompt.
 */
export default function usePWAInstall() {
  const [deferredPrompt, setDeferredPrompt] = useState(null);
  const [isStandalone, setIsStandalone] = useState(false);
  const [installState, setInstallState] = useState("idle"); // idle | prompting | accepted | dismissed

  useEffect(() => {
    const mq = window.matchMedia?.("(display-mode: standalone)");
    const updateStandalone = () =>
      setIsStandalone(Boolean(mq?.matches || window.navigator.standalone));
    updateStandalone();
    mq?.addEventListener?.("change", updateStandalone);

    const onBeforeInstall = (e) => {
      e.preventDefault();
      setDeferredPrompt(e);
    };
    const onInstalled = () => {
      setDeferredPrompt(null);
      setInstallState("accepted");
      setIsStandalone(true);
    };

    window.addEventListener("beforeinstallprompt", onBeforeInstall);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      mq?.removeEventListener?.("change", updateStandalone);
      window.removeEventListener("beforeinstallprompt", onBeforeInstall);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  const install = useCallback(async () => {
    if (!deferredPrompt) return null;
    setInstallState("prompting");
    deferredPrompt.prompt();
    try {
      const choice = await deferredPrompt.userChoice;
      setInstallState(choice?.outcome === "accepted" ? "accepted" : "dismissed");
      setDeferredPrompt(null);
      return choice?.outcome;
    } catch {
      setInstallState("dismissed");
      setDeferredPrompt(null);
      return "dismissed";
    }
  }, [deferredPrompt]);

  return {
    canInstall: Boolean(deferredPrompt) && !isStandalone,
    isStandalone,
    installState,
    install,
  };
}
