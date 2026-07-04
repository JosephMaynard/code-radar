import { useEffect } from "react";
import { useRadar } from "../state/store";

export function Toast() {
  const toast = useRadar((s) => s.toast);
  const clearToast = useRadar((s) => s.clearToast);
  const resetView = useRadar((s) => s.resetView);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(clearToast, toast.action ? 12000 : 4000);
    return () => clearTimeout(timer);
  }, [toast, clearToast]);

  if (!toast) return null;
  return (
    <div className="toast panel" key={toast.key}>
      <span>{toast.message}</span>
      {toast.action === "reset" && (
        <button onClick={resetView}>Reset view</button>
      )}
    </div>
  );
}
