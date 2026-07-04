import { Search } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { roleColor } from "../palette";
import { useRadar } from "../state/store";

const MAX_RESULTS = 12;

export function SearchPalette() {
  const report = useRadar((s) => s.report)!;
  const derived = useRadar((s) => s.derived)!;
  const open = useRadar((s) => s.searchOpen);
  const setOpen = useRadar((s) => s.setSearchOpen);
  const select = useRadar((s) => s.select);
  const flyToFile = useRadar((s) => s.flyToFile);

  const [query, setQuery] = useState("");
  const [cursor, setCursor] = useState(0);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setQuery("");
      setCursor(0);
      requestAnimationFrame(() => input.current?.focus());
    }
  }, [open]);

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    const scored: Array<{ id: number; score: number }> = [];
    for (let id = 0; id < report.files.length; id += 1) {
      const path = report.files[id].path.toLowerCase();
      const base = path.split("/").pop() ?? path;
      let score = -1;
      if (base.startsWith(q)) score = 3;
      else if (base.includes(q)) score = 2;
      else if (path.includes(q)) score = 1;
      if (score >= 0) scored.push({ id, score: score * 1000 + derived.fanIn[id] });
    }
    return scored
      .sort((a, b) => b.score - a.score)
      .slice(0, MAX_RESULTS)
      .map((entry) => entry.id);
  }, [query, report, derived]);

  if (!open) return null;

  const choose = (id: number) => {
    const state = useRadar.getState();
    const cluster = derived.clusterOf[id];
    // Picking a file from the module map (or another module) drills in first.
    if (state.viewMode === "map" && state.expandedCluster !== cluster) state.expandCluster(cluster);
    select(id);
    flyToFile(id);
    setOpen(false);
  };

  return (
    <div className="searchScrim" onClick={() => setOpen(false)}>
      <div className="searchPalette panel" onClick={(event) => event.stopPropagation()}>
        <label className="searchRow">
          <Search size={15} />
          <input
            ref={input}
            value={query}
            placeholder="Jump to a file…"
            onChange={(event) => {
              setQuery(event.target.value);
              setCursor(0);
            }}
            onKeyDown={(event) => {
              if (event.key === "ArrowDown") {
                event.preventDefault();
                setCursor((value) => Math.min(value + 1, results.length - 1));
              } else if (event.key === "ArrowUp") {
                event.preventDefault();
                setCursor((value) => Math.max(value - 1, 0));
              } else if (event.key === "Enter" && results[cursor] !== undefined) {
                choose(results[cursor]);
              } else if (event.key === "Escape") {
                setOpen(false);
              }
            }}
          />
          <kbd>esc</kbd>
        </label>
        {results.length > 0 && (
          <ul className="searchResults">
            {results.map((id, index) => (
              <li key={id}>
                <button className={index === cursor ? "active" : ""} onMouseEnter={() => setCursor(index)} onClick={() => choose(id)}>
                  <span className="dot" style={{ background: roleColor(derived.primaryRole[id]) }} />
                  <span className="path">{report.files[id].path}</span>
                  <span className="meta" title="Fan-in">↓{derived.fanIn[id]}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
        {query && results.length === 0 && <p className="searchEmpty">No files match “{query}”.</p>}
      </div>
    </div>
  );
}
