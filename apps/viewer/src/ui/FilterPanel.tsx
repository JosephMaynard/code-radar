import type { FileRole } from "@code-radar/shared";
import { useMemo } from "react";
import { ROLE_PRIORITY, roleColor } from "../palette";
import { useRadar } from "../state/store";

export function FilterPanel() {
  const report = useRadar((s) => s.report)!;
  const derived = useRadar((s) => s.derived)!;
  const hiddenRoles = useRadar((s) => s.hiddenRoles);
  const toggleRole = useRadar((s) => s.toggleRole);
  const showEdges = useRadar((s) => s.showEdges);
  const setShowEdges = useRadar((s) => s.setShowEdges);
  const showExternals = useRadar((s) => s.showExternals);
  const setShowExternals = useRadar((s) => s.setShowExternals);
  const showLabels = useRadar((s) => s.showLabels);
  const setShowLabels = useRadar((s) => s.setShowLabels);
  const focus = useRadar((s) => s.focus);
  const select = useRadar((s) => s.select);

  const roleCounts = useMemo(() => {
    const counts = new Map<FileRole, number>();
    for (let id = 0; id < report.files.length; id += 1) {
      const role = derived.primaryRole[id];
      counts.set(role, (counts.get(role) ?? 0) + 1);
    }
    return counts;
  }, [report, derived]);

  const roles = ROLE_PRIORITY.filter((role) => (roleCounts.get(role) ?? 0) > 0);

  return (
    <aside className="filterPanel panel">
      <h2>Filters</h2>
      <ul className="roleList">
        {roles.map((role) => {
          const hidden = hiddenRoles.has(role);
          return (
            <li key={role}>
              <button className={hidden ? "roleChip hidden" : "roleChip"} onClick={() => toggleRole(role)} title={hidden ? `Show ${role} files` : `Hide ${role} files`}>
                <span className="dot" style={{ background: roleColor(role) }} />
                <span className="roleName">{role}</span>
                <span className="count">{roleCounts.get(role)}</span>
              </button>
            </li>
          );
        })}
      </ul>
      <div className="toggleRow">
        <label>
          <input type="checkbox" checked={showEdges} onChange={(event) => setShowEdges(event.target.checked)} />
          Imports <kbd>E</kbd>
        </label>
        <label>
          <input type="checkbox" checked={showExternals} onChange={(event) => setShowExternals(event.target.checked)} />
          Blackwall &amp; packages <kbd>X</kbd>
        </label>
        <label>
          <input type="checkbox" checked={showLabels} onChange={(event) => setShowLabels(event.target.checked)} />
          Labels <kbd>L</kbd>
        </label>
      </div>
      {focus && (
        <button className="clearFocus" onClick={() => select(null)}>
          Clear focus <kbd>esc</kbd>
        </button>
      )}
    </aside>
  );
}
