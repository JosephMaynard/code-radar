import { useRadar } from "../state/store";

export function Hud() {
  const report = useRadar((s) => s.report)!;
  const setLens = useRadar((s) => s.setLens);
  const cycles = report.graph.cycles.length;

  return (
    <header className="hud panel">
      <div className="brand">
        <span className="brandMark">◉</span>
        <div>
          <p className="eyebrow">CODE RADAR</p>
          <h1>{report.project.name}</h1>
        </div>
      </div>
      <dl className="hudStats">
        <div>
          <dt>files</dt>
          <dd>{report.files.length}</dd>
        </div>
        <div>
          <dt>imports</dt>
          <dd>{report.graph.imports.length}</dd>
        </div>
        <div>
          <dt>packages</dt>
          <dd>{report.packages.length}</dd>
        </div>
        <div>
          <dt>cycles</dt>
          <dd>
            {cycles > 0 ? (
              <button className="linkish warnText" onClick={() => setLens("cycles")} title="Show circular imports">
                {cycles}
              </button>
            ) : (
              "0"
            )}
          </dd>
        </div>
      </dl>
    </header>
  );
}
