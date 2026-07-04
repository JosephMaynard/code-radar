import { X } from "lucide-react";
import { useRadar } from "../state/store";

const SHORTCUTS: Array<[string, string]> = [
  ["Drag", "Orbit the radar"],
  ["Scroll / pinch", "Zoom"],
  ["W A S D + Q E", "Move (hold Shift to boost)"],
  ["F", "Flight mode — mouse look, ESC to exit"],
  ["R", "Reset the view"],
  ["Click", "Select a file and focus its neighbourhood"],
  ["Double-click", "Fly to a file"],
  ["⌘K or /", "Jump to a file"],
  ["1–5", "Switch lens"],
  ["E / X / L", "Toggle imports / Blackwall / labels"],
  ["Esc", "Clear selection, close panels"]
];

export function HelpOverlay() {
  const open = useRadar((s) => s.helpOpen);
  const setOpen = useRadar((s) => s.setHelpOpen);
  if (!open) return null;
  return (
    <div className="searchScrim" onClick={() => setOpen(false)}>
      <div className="helpOverlay panel" onClick={(event) => event.stopPropagation()}>
        <header>
          <h2>Flying the radar</h2>
          <button title="Close" onClick={() => setOpen(false)}>
            <X size={15} />
          </button>
        </header>
        <table>
          <tbody>
            {SHORTCUTS.map(([keys, action]) => (
              <tr key={keys}>
                <td>
                  <kbd>{keys}</kbd>
                </td>
                <td>{action}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="legendNote">
          Depth means import depth: files at the front are entry points nothing imports; every file
          sits behind the files that import it; external packages live beyond the wall at the back.
        </p>
        <p className="legendNote">
          Everything renders locally from code-radar.json. Nothing is uploaded.
        </p>
      </div>
    </div>
  );
}
