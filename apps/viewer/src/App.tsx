import { Canvas } from "@react-three/fiber";
import { useEffect, useState } from "react";
import { SceneRoot } from "./scene/SceneRoot";
import { useRadar } from "./state/store";
import { CameraDock } from "./ui/CameraDock";
import { DetailPanel } from "./ui/DetailPanel";
import { DropZone, readReportFile } from "./ui/DropZone";
import { FilterPanel } from "./ui/FilterPanel";
import { HelpOverlay } from "./ui/HelpOverlay";
import { Hud } from "./ui/Hud";
import { Legend } from "./ui/Legend";
import { LensSwitcher } from "./ui/LensSwitcher";
import { SearchPalette } from "./ui/SearchPalette";
import { Toast } from "./ui/Toast";
import { ViewBar } from "./ui/ViewBar";
import { useShortcuts } from "./ui/useShortcuts";

export default function App() {
  const report = useRadar((s) => s.report);
  const loadReport = useRadar((s) => s.loadReport);
  const select = useRadar((s) => s.select);
  const cameraMode = useRadar((s) => s.cameraMode);
  const flyLocked = useRadar((s) => s.flyLocked);
  const [dragging, setDragging] = useState(false);

  useShortcuts();

  useEffect(() => {
    fetch("/data/code-radar.json")
      .then((response) => (response.ok ? response.json() : null))
      .then((data) => {
        if (data) loadReport(data);
      })
      .catch(() => {
        // No served report: the drop zone handles it.
      });
  }, [loadReport]);

  useEffect(() => {
    let depth = 0;
    const onDragEnter = (event: DragEvent) => {
      if (!event.dataTransfer?.types.includes("Files")) return;
      depth += 1;
      setDragging(true);
    };
    const onDragLeave = () => {
      depth = Math.max(0, depth - 1);
      if (depth === 0) setDragging(false);
    };
    const onDragOver = (event: DragEvent) => event.preventDefault();
    const onDrop = (event: DragEvent) => {
      event.preventDefault();
      depth = 0;
      setDragging(false);
      const file = event.dataTransfer?.files?.[0];
      if (file) void readReportFile(file);
    };
    window.addEventListener("dragenter", onDragEnter);
    window.addEventListener("dragleave", onDragLeave);
    window.addEventListener("dragover", onDragOver);
    window.addEventListener("drop", onDrop);
    return () => {
      window.removeEventListener("dragenter", onDragEnter);
      window.removeEventListener("dragleave", onDragLeave);
      window.removeEventListener("dragover", onDragOver);
      window.removeEventListener("drop", onDrop);
    };
  }, []);

  if (!report) {
    return (
      <>
        <DropZone />
        {dragging && <div className="dragOverlay">Drop code-radar.json to open it</div>}
      </>
    );
  }

  return (
    <div className="app">
      <Canvas
        dpr={[1, 2]}
        camera={{ fov: 55, near: 0.5, far: 8000, position: [0, 24, 150] }}
        gl={{ antialias: true, powerPreference: "high-performance" }}
        onPointerMissed={(event) => {
          if (event.type === "click") select(null);
        }}
      >
        <SceneRoot />
      </Canvas>

      <Hud />
      <LensSwitcher />
      <ViewBar />
      <FilterPanel />
      <DetailPanel />
      <Legend />
      <CameraDock />
      <SearchPalette />
      <HelpOverlay />
      <Toast />

      {cameraMode === "fly" && !flyLocked && (
        <div id="fly-capture" className="flyCapture">
          <div className="panel">
            <h2>Flight mode armed</h2>
            <p>Click to take the stick — mouse to look, WASD + QE to move, Shift to boost, ESC to eject.</p>
          </div>
        </div>
      )}
      {dragging && <div className="dragOverlay">Drop code-radar.json to open it</div>}
    </div>
  );
}
