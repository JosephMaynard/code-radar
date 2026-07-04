import { Radar } from "lucide-react";
import { useRef } from "react";
import { useRadar } from "../state/store";

/** First-run screen: how to generate a report, plus drag-drop / file picker. */
export function DropZone() {
  const loadError = useRadar((s) => s.loadError);
  const input = useRef<HTMLInputElement>(null);

  return (
    <main className="dropZone">
      <div className="dropCard panel">
        <div className="brand big">
          <Radar size={30} />
          <h1>Code Radar</h1>
        </div>
        <p className="tagline">See the shape of your codebase.</p>
        {loadError && <p className="error">{loadError}</p>}
        <ol>
          <li>
            Scan a project: <code>code-radar scan --target . --open</code>
          </li>
          <li>
            …or drop an existing <code>code-radar.json</code> anywhere in this window.
          </li>
        </ol>
        <button className="aiButton" onClick={() => input.current?.click()}>
          Choose code-radar.json
        </button>
        <input
          ref={input}
          type="file"
          accept="application/json,.json"
          hidden
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) void readReportFile(file);
          }}
        />
        <p className="legendNote">The report is parsed in this window only. Nothing is uploaded, nothing persists.</p>
      </div>
    </main>
  );
}

export async function readReportFile(file: File) {
  const { loadReport, setLoadError } = useRadar.getState();
  try {
    const text = await file.text();
    loadReport(JSON.parse(text));
  } catch (error) {
    setLoadError(`Could not read ${file.name}: ${error instanceof Error ? error.message : String(error)}`);
  }
}
