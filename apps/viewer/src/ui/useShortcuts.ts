import { useEffect } from "react";
import { useRadar, type Lens } from "../state/store";

const LENS_KEYS: Record<string, Lens> = {
  "1": "structure",
  "2": "activity",
  "3": "coverage",
  "4": "cycles",
  "5": "react"
};

export function useShortcuts() {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const state = useRadar.getState();
      const target = event.target as HTMLElement | null;
      const typing = target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable);

      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        state.setSearchOpen(!state.searchOpen);
        return;
      }
      if (typing) return;

      if (event.key === "/") {
        event.preventDefault();
        state.setSearchOpen(true);
        return;
      }
      if (event.key === "Escape") {
        if (state.searchOpen) state.setSearchOpen(false);
        else if (state.helpOpen) state.setHelpOpen(false);
        else if (state.cameraMode === "fly") state.setCameraMode("orbit");
        else if (state.selected !== null || state.selectedPackage !== null || state.selectedCluster !== null) state.select(null);
        else if (state.expandedCluster !== null) state.expandCluster(null);
        return;
      }
      if (event.metaKey || event.ctrlKey || event.altKey) return;

      switch (event.key) {
        case "r":
        case "R":
          state.resetView();
          break;
        case "f":
        case "F":
          state.setCameraMode(state.cameraMode === "fly" ? "orbit" : "fly");
          break;
        case "l":
        case "L":
          state.setShowLabels(!state.showLabels);
          break;
        case "e":
        case "E":
          state.setShowEdges(!state.showEdges);
          break;
        case "x":
        case "X":
          state.setShowExternals(!state.showExternals);
          break;
        case "?":
          state.setHelpOpen(!state.helpOpen);
          break;
        default:
          if (LENS_KEYS[event.key]) state.setLens(LENS_KEYS[event.key]);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);
}
