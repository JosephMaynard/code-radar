import { ArrowLeft } from "lucide-react";
import { MAP_MODE_THRESHOLD, useRadar } from "../state/store";

/** Map/Files switch plus the breadcrumb shown while drilled into a module. */
const LAYOUTS: Array<{ mode: "react" | "terrain" | "flat" | "radar"; label: string; title: string }> = [
  { mode: "react", label: "React", title: "Component render tree — entry at top, stores left, hooks right" },
  { mode: "terrain", label: "Terrain", title: "Folder districts on a flat map — files stand on their territory" },
  { mode: "flat", label: "Flat", title: "Force-directed clusters on a single 2D plane" },
  { mode: "radar", label: "Radar", title: "Most-imported core at the bullseye, entry points on the rim" }
];

export function ViewBar() {
  const report = useRadar((s) => s.report)!;
  const derived = useRadar((s) => s.derived)!;
  const viewMode = useRadar((s) => s.viewMode);
  const setViewMode = useRadar((s) => s.setViewMode);
  const layoutMode = useRadar((s) => s.layoutMode);
  const setLayoutMode = useRadar((s) => s.setLayoutMode);
  const expandedCluster = useRadar((s) => s.expandedCluster);
  const expandCluster = useRadar((s) => s.expandCluster);

  const big = report.files.length > MAP_MODE_THRESHOLD;

  return (
    <div className="viewBar">
      <nav className="panel viewToggle" aria-label="Layout">
        {LAYOUTS.map(({ mode, label, title }) => (
          <button key={mode} className={layoutMode === mode ? "active" : ""} onClick={() => setLayoutMode(mode)} title={title}>
            {label}
          </button>
        ))}
      </nav>
      <nav className="panel viewToggle" aria-label="View">
        <button className={viewMode === "map" ? "active" : ""} onClick={() => setViewMode("map")} title="One node per module">
          Map
        </button>
        <button
          className={viewMode === "files" ? "active" : ""}
          onClick={() => setViewMode("files")}
          title={big ? "Every file — heavy on a repo this size" : "Every file"}
        >
          Files{big ? " ⚠" : ""}
        </button>
      </nav>
      {expandedCluster !== null && (
        <div className="panel breadcrumb">
          <button onClick={() => expandCluster(null)} title="Back to the module map (Esc)">
            <ArrowLeft size={14} /> map
          </button>
          <span className="crumbName">{derived.clusterNames[expandedCluster]}</span>
          <span className="crumbCount">{derived.clusterMembers[expandedCluster].length} files</span>
        </div>
      )}
    </div>
  );
}
