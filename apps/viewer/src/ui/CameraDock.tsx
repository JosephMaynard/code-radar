import { CircleHelp, Plane, RotateCcw } from "lucide-react";
import { useRadar } from "../state/store";

export function CameraDock() {
  const resetView = useRadar((s) => s.resetView);
  const cameraMode = useRadar((s) => s.cameraMode);
  const setCameraMode = useRadar((s) => s.setCameraMode);
  const setHelpOpen = useRadar((s) => s.setHelpOpen);
  const helpOpen = useRadar((s) => s.helpOpen);
  const layoutSettled = useRadar((s) => s.layoutSettled);

  return (
    <div className="cameraDock panel">
      <button onClick={resetView} title="Reset view (R)">
        <RotateCcw size={15} /> Reset
      </button>
      <button
        className={cameraMode === "fly" ? "active" : ""}
        onClick={() => setCameraMode(cameraMode === "fly" ? "orbit" : "fly")}
        title="Toggle flight mode (F) — WASD + mouse look"
      >
        <Plane size={15} /> Fly
      </button>
      <button onClick={() => setHelpOpen(!helpOpen)} title="Help (?)">
        <CircleHelp size={15} />
      </button>
      {!layoutSettled && <span className="settling">settling layout…</span>}
    </div>
  );
}
