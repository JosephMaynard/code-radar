import { ClipboardCopy, Crosshair, X } from "lucide-react";
import { useMemo } from "react";
import { buildAiContext } from "../graph/aiContext";
import { roleColor } from "../palette";
import { useRadar } from "../state/store";

export function DetailPanel() {
  const selected = useRadar((s) => s.selected);
  const selectedPackage = useRadar((s) => s.selectedPackage);
  const selectedCluster = useRadar((s) => s.selectedCluster);
  if (selected !== null) return <FileDetail id={selected} />;
  if (selectedPackage !== null) return <PackageDetail id={selectedPackage} />;
  if (selectedCluster !== null) return <ClusterDetail id={selectedCluster} />;
  return null;
}

function ClusterDetail({ id }: { id: number }) {
  const report = useRadar((s) => s.report)!;
  const derived = useRadar((s) => s.derived)!;
  const selectCluster = useRadar((s) => s.selectCluster);
  const expandCluster = useRadar((s) => s.expandCluster);
  const select = useRadar((s) => s.select);

  const members = derived.clusterMembers[id];
  const totalLines = members.reduce((sum, file) => sum + report.files[file].lines, 0);
  const topFiles = [...members].sort((a, b) => derived.fanIn[b] - derived.fanIn[a]).slice(0, 10);
  const importsTo = derived.clusterEdges.filter(([from]) => from === id).slice(0, 8);
  const importedFrom = derived.clusterEdges.filter(([, to]) => to === id).slice(0, 8);

  const openFile = (fileId: number) => {
    expandCluster(id);
    select(fileId);
  };

  return (
    <aside className="detailPanel panel">
      <header>
        <div className="detailTitle">
          <h2>{derived.clusterNames[id]}</h2>
          <p className="pathRow">
            {members.length} files · {totalLines.toLocaleString()} lines · mostly {derived.clusterDominantRole[id]}
          </p>
        </div>
        <div className="detailActions">
          <button title="Close" onClick={() => selectCluster(null)}>
            <X size={15} />
          </button>
        </div>
      </header>

      <button className="aiButton" onClick={() => expandCluster(id)}>
        Open this module
      </button>

      {importsTo.length > 0 && (
        <section className="listBlock">
          <h3>Imports from</h3>
          <ul>
            {importsTo.map(([, to, volume]) => (
              <li key={to}>
                <button className="linkish" onClick={() => selectCluster(to)}>
                  {derived.clusterNames[to]} <span className="muted">×{volume}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
      {importedFrom.length > 0 && (
        <section className="listBlock">
          <h3>Imported by</h3>
          <ul>
            {importedFrom.map(([from, , volume]) => (
              <li key={from}>
                <button className="linkish" onClick={() => selectCluster(from)}>
                  {derived.clusterNames[from]} <span className="muted">×{volume}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="listBlock">
        <h3>Key files (by fan-in)</h3>
        <ul>
          {topFiles.map((fileId) => (
            <li key={fileId}>
              <button className="linkish" title={report.files[fileId].path} onClick={() => openFile(fileId)}>
                {report.files[fileId].path.split("/").pop()} <span className="muted">↓{derived.fanIn[fileId]}</span>
              </button>
            </li>
          ))}
        </ul>
      </section>
    </aside>
  );
}

function FileDetail({ id }: { id: number }) {
  const report = useRadar((s) => s.report)!;
  const derived = useRadar((s) => s.derived)!;
  const select = useRadar((s) => s.select);
  const selectPackage = useRadar((s) => s.selectPackage);
  const flyToFile = useRadar((s) => s.flyToFile);
  const setLens = useRadar((s) => s.setLens);
  const showToast = useRadar((s) => s.showToast);

  const file = report.files[id];
  const aiContext = useMemo(() => buildAiContext(report, derived, id), [report, derived, id]);

  const copy = async (text: string, message: string) => {
    try {
      await navigator.clipboard.writeText(text);
      showToast(message);
    } catch {
      showToast("Clipboard unavailable — is the viewer served over localhost?");
    }
  };

  return (
    <aside className="detailPanel panel">
      <header>
        <div className="detailTitle">
          <h2 title={file.path}>{file.path.split("/").pop()}</h2>
          <button className="pathRow linkish" title="Copy path" onClick={() => copy(file.path, "Path copied")}>
            {file.path}
          </button>
        </div>
        <div className="detailActions">
          <button title="Fly to file" onClick={() => flyToFile(id)}>
            <Crosshair size={15} />
          </button>
          <button title="Close" onClick={() => select(null)}>
            <X size={15} />
          </button>
        </div>
      </header>

      <div className="chips">
        {file.roles.map((role) => (
          <span key={role} className="chip" style={{ borderColor: roleColor(role) }}>
            {role}
          </span>
        ))}
        {file.workspace !== undefined && <span className="chip">{report.project.workspaces[file.workspace].name}</span>}
      </div>

      <dl className="statGrid">
        <div>
          <dt>lines</dt>
          <dd>{file.lines}</dd>
        </div>
        <div>
          <dt>imported by</dt>
          <dd>{derived.fanIn[id]}</dd>
        </div>
        <div>
          <dt>imports</dt>
          <dd>{derived.fanOut[id]}</dd>
        </div>
        <div>
          <dt>packages</dt>
          <dd>{derived.packagesOf[id].length}</dd>
        </div>
      </dl>

      {derived.signals[id].length > 0 && (
        <div className="chips signals">
          {derived.signals[id].map((signal) => (
            <span key={signal} className={signal === "in-cycle" ? "chip warn" : "chip"}>
              {signal}
            </span>
          ))}
        </div>
      )}

      {derived.cycleOf[id] !== -1 && (
        <button className="cycleNotice" onClick={() => setLens("cycles")}>
          Part of a circular import group of {report.graph.cycles[derived.cycleOf[id]].length} files — inspect
        </button>
      )}

      <FileList title={`Imported by (${derived.fanIn[id]})`} ids={derived.incoming[id]} onPick={select} report={report} />
      <FileList title={`Imports (${derived.fanOut[id]})`} ids={derived.outgoing[id]} onPick={select} report={report} />
      {derived.rendersIn[id].length > 0 && (
        <FileList title={`Rendered by (${derived.rendersIn[id].length})`} ids={derived.rendersIn[id]} onPick={select} report={report} />
      )}
      {derived.rendersOut[id].length > 0 && (
        <FileList title={`Renders (${derived.rendersOut[id].length})`} ids={derived.rendersOut[id]} onPick={select} report={report} />
      )}
      {derived.nearbyTests[id].length > 0 && (
        <FileList title={`Nearby tests (${derived.nearbyTests[id].length})`} ids={derived.nearbyTests[id]} onPick={select} report={report} />
      )}

      {derived.packagesOf[id].length > 0 && (
        <section className="listBlock">
          <h3>External packages</h3>
          <ul>
            {derived.packagesOf[id].map((pkg) => (
              <li key={pkg}>
                <button className="linkish" onClick={() => selectPackage(pkg)}>
                  {report.packages[pkg].name}
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {file.hooks && file.hooks.length > 0 && (
        <section className="listBlock">
          <h3>Hooks</h3>
          <div className="chips">
            {file.hooks.map((hook) => (
              <span key={hook} className="chip subtle">
                {hook}
              </span>
            ))}
          </div>
        </section>
      )}

      {(file.git || file.coverage) && (
        <section className="listBlock">
          <h3>Activity &amp; coverage</h3>
          <ul className="plain">
            {file.git && (
              <li>
                {file.git.commits ?? 0} commits
                {file.git.recentCommits ? `, ${file.git.recentCommits} recent` : ""}
                {file.git.authors ? `, ${file.git.authors} author${file.git.authors === 1 ? "" : "s"}` : ""}
              </li>
            )}
            {file.git?.lastTouchedAt && <li>last touched {file.git.lastTouchedAt.slice(0, 10)}</li>}
            {file.coverage?.lines !== undefined && (
              <li>
                coverage {file.coverage.lines}% lines
                {file.coverage.branches !== undefined ? `, ${file.coverage.branches}% branches` : ""}
              </li>
            )}
          </ul>
        </section>
      )}

      {file.unresolved && file.unresolved.length > 0 && (
        <section className="listBlock">
          <h3>Unresolved imports</h3>
          <ul className="plain mono">
            {file.unresolved.map((specifier) => (
              <li key={specifier}>{specifier}</li>
            ))}
          </ul>
        </section>
      )}

      <button className="aiButton" onClick={() => copy(aiContext, "AI context copied — paste it into your agent")}>
        <ClipboardCopy size={15} /> Copy AI context
      </button>
    </aside>
  );
}

function PackageDetail({ id }: { id: number }) {
  const report = useRadar((s) => s.report)!;
  const derived = useRadar((s) => s.derived)!;
  const select = useRadar((s) => s.select);
  const selectPackage = useRadar((s) => s.selectPackage);
  const flyToPackage = useRadar((s) => s.flyToPackage);
  const pkg = report.packages[id];
  const users = derived.usersOfPackage[id];
  const deps = derived.packageDepsOut[id];
  const dependents = derived.packageDepsIn[id];

  const transitive = useMemo(() => {
    const seen = new Set<number>([id]);
    const queue = [id];
    while (queue.length > 0) {
      for (const dep of derived.packageDepsOut[queue.pop()!]) {
        if (!seen.has(dep)) {
          seen.add(dep);
          queue.push(dep);
        }
      }
    }
    return seen.size - 1;
  }, [derived, id]);

  const kind = pkg.declaredAs
    ? pkg.declaredAs.join(", ")
    : dependents.length > 0
      ? "sub-dependency"
      : "not declared in a scanned package.json";

  return (
    <aside className="detailPanel panel">
      <header>
        <div className="detailTitle">
          <h2>{pkg.name}</h2>
          <p className="pathRow">
            {pkg.version ?? "version unknown"} · {kind}
            {transitive > 0 ? ` · ${transitive} transitive dep${transitive === 1 ? "" : "s"}` : ""}
          </p>
        </div>
        <div className="detailActions">
          <button title="Fly to package" onClick={() => flyToPackage(id)}>
            <Crosshair size={15} />
          </button>
          <button title="Close" onClick={() => selectPackage(null)}>
            <X size={15} />
          </button>
        </div>
      </header>
      <PackageList title={`Depends on (${deps.length})`} ids={deps} onPick={selectPackage} report={report} />
      <PackageList title={`Required by (${dependents.length})`} ids={dependents} onPick={selectPackage} report={report} />
      {users.length > 0 ? (
        <FileList title={`Used by (${users.length})`} ids={users} onPick={select} report={report} />
      ) : dependents.length > 0 ? (
        <p className="muted">Pulled in by other packages — not imported directly by project files.</p>
      ) : (
        <p className="muted">Declared but never imported by a scanned file.</p>
      )}
    </aside>
  );
}

function PackageList({
  title,
  ids,
  onPick,
  report
}: {
  title: string;
  ids: number[];
  onPick: (id: number) => void;
  report: NonNullable<ReturnType<typeof useRadar.getState>["report"]>;
}) {
  if (ids.length === 0) return null;
  return (
    <section className="listBlock">
      <h3>{title}</h3>
      <ul>
        {ids.slice(0, 40).map((id) => (
          <li key={id}>
            <button className="linkish" onClick={() => onPick(id)}>
              {report.packages[id].name} <span className="muted">{report.packages[id].version ?? ""}</span>
            </button>
          </li>
        ))}
        {ids.length > 40 && <li className="muted">+{ids.length - 40} more</li>}
      </ul>
    </section>
  );
}

function FileList({
  title,
  ids,
  onPick,
  report
}: {
  title: string;
  ids: number[];
  onPick: (id: number) => void;
  report: NonNullable<ReturnType<typeof useRadar.getState>["report"]>;
}) {
  if (ids.length === 0) return null;
  return (
    <section className="listBlock">
      <h3>{title}</h3>
      <ul>
        {ids.slice(0, 40).map((id) => (
          <li key={id}>
            <button className="linkish" title={report.files[id].path} onClick={() => onPick(id)}>
              {report.files[id].path}
            </button>
          </li>
        ))}
        {ids.length > 40 && <li className="muted">+{ids.length - 40} more</li>}
      </ul>
    </section>
  );
}
