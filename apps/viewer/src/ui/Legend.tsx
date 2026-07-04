import { ATTENTION, CATEGORICAL, NEUTRALS, NO_DATA, PACKAGE_COLOR, activityColor, coverageColor } from "../palette";
import { useRadar } from "../state/store";

export function Legend() {
  const lens = useRadar((s) => s.lens);
  const showExternals = useRadar((s) => s.showExternals);
  const viewMode = useRadar((s) => s.viewMode);
  const expandedCluster = useRadar((s) => s.expandedCluster);

  if (viewMode === "map" && expandedCluster === null) {
    return (
      <aside className="legend panel">
        <p className="legendNote">Each node is a module. Size = files, color = dominant role, cable brightness = import volume.</p>
        <p className="legendNote">Click for details, double-click to open a module.</p>
      </aside>
    );
  }

  return (
    <aside className="legend panel">
      {lens === "structure" && (
        <>
          <LegendRow color={CATEGORICAL.component!} label="component" />
          <LegendRow color={CATEGORICAL.hook!} label="hook" />
          <LegendRow color={CATEGORICAL.store!} label="store" />
          <LegendRow color={CATEGORICAL.route!} label="route" />
          <LegendRow color={CATEGORICAL.test!} label="test / story" />
          <LegendRow color={NEUTRALS.source!} label="source" />
          {showExternals && <LegendRow color={PACKAGE_COLOR} label="external package" shape="diamond" />}
        </>
      )}
      {lens === "activity" && (
        <>
          <GradientRow from={activityColor(0)} to={activityColor(1)} fromLabel="dormant" toLabel="hot" />
          <LegendRow color={NO_DATA} label="no git data" />
          <p className="legendNote">Glow = active in the last 90 days.</p>
        </>
      )}
      {lens === "coverage" && (
        <>
          <GradientRow from={coverageColor(0)} to={coverageColor(1)} fromLabel="0%" toLabel="100%" />
          <LegendRow color={NO_DATA} label="no coverage data" />
          <LegendRow color={ATTENTION} label="glow = under 50%" />
        </>
      )}
      {lens === "cycles" && (
        <>
          <LegendRow color={ATTENTION} label="in a circular import group" />
          <LegendRow color={NEUTRALS.generated!} label="not in a cycle" />
          <p className="legendNote">Bright edges trace each cycle.</p>
        </>
      )}
      {lens === "react" && (
        <>
          <LegendRow color={CATEGORICAL.component!} label="component" />
          <LegendRow color={CATEGORICAL.hook!} label="hook" />
          <LegendRow color={CATEGORICAL.store!} label="store" />
          <LegendRow color={CATEGORICAL.route!} label="route" />
          <p className="legendNote">Bright edges = renders; dim edges = imports.</p>
        </>
      )}
    </aside>
  );
}

function LegendRow({ color, label, shape }: { color: string; label: string; shape?: "diamond" }) {
  return (
    <div className="legendRow">
      <span className={shape === "diamond" ? "dot diamond" : "dot"} style={{ background: color }} />
      {label}
    </div>
  );
}

function GradientRow({ from, to, fromLabel, toLabel }: { from: string; to: string; fromLabel: string; toLabel: string }) {
  return (
    <div className="legendRow gradientRow">
      <span>{fromLabel}</span>
      <span className="gradientBar" style={{ background: `linear-gradient(90deg, ${from}, ${to})` }} />
      <span>{toLabel}</span>
    </div>
  );
}
