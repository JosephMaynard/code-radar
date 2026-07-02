import React, { useEffect, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { Clipboard, Eye, EyeOff, Search } from "lucide-react";
import * as THREE from "three";
import type { RadarFile, RadarReport } from "../../../packages/shared/src/index.js";
import "./styles.css";

type RoleFilter = "all" | "source" | "test" | "component" | "route" | "config" | "style" | "markdown";

function App() {
  const [report, setReport] = useState<RadarReport | null>(null);
  const [error, setError] = useState("");
  const [selectedPath, setSelectedPath] = useState("");
  const [search, setSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState<RoleFilter>("all");
  const [showEdges, setShowEdges] = useState(true);
  const [raw, setRaw] = useState(false);

  useEffect(() => {
    fetch("/data/code-radar.json")
      .then((response) => {
        if (!response.ok) throw new Error(`Failed to load report JSON (${response.status})`);
        return response.json();
      })
      .then((data: RadarReport) => {
        setReport(data);
        setSelectedPath(data.files[0]?.path ?? "");
      })
      .catch((err: Error) => setError(err.message));
  }, []);

  const visibleFiles = useMemo(() => {
    const query = search.toLowerCase();
    return (report?.files ?? []).filter((file) => {
      const matchesSearch = !query || file.path.toLowerCase().includes(query);
      const matchesRole = roleFilter === "all" || file.roles.includes(roleFilter);
      return matchesSearch && matchesRole;
    });
  }, [report, search, roleFilter]);
  const selected = report?.files.find((file) => file.path === selectedPath) ?? visibleFiles[0];

  if (error) return <State title="Report failed to load" detail={error} />;
  if (!report) return <State title="Reading radar data" detail="Loading /data/code-radar.json over HTTP" />;

  return (
    <main className="shell">
      <header className="topbar">
        <div>
          <p className="eyebrow">Code Radar</p>
          <h1>{report.project.name}</h1>
          <p className="muted">{report.metadata.targetPath}</p>
        </div>
        <div className="metrics">
          <Metric label="Files" value={report.project.summary.totalFiles} />
          <Metric label="Imports" value={report.graph.edges.filter((edge) => edge.type === "imports").length} />
          <Metric label="Workspaces" value={report.project.summary.workspaceCount} />
          <Metric label="Generated" value={new Date(report.metadata.generatedAt).toLocaleString()} />
        </div>
      </header>

      <section className="workspace">
        <aside className="controls">
          <label className="search">
            <Search size={16} />
            <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search files" />
          </label>
          <select value={roleFilter} onChange={(event) => setRoleFilter(event.target.value as RoleFilter)}>
            {["all", "source", "test", "component", "route", "config", "style", "markdown"].map((role) => (
              <option key={role}>{role}</option>
            ))}
          </select>
          <button className="iconText" onClick={() => setShowEdges((value) => !value)}>
            {showEdges ? <Eye size={16} /> : <EyeOff size={16} />} Edges
          </button>
          <div className="fileList">
            {visibleFiles.slice(0, 120).map((file) => (
              <button key={file.path} className={file.path === selected?.path ? "active row" : "row"} onClick={() => setSelectedPath(file.path)}>
                <span>{file.path}</span>
                <b>{file.fanIn}/{file.fanOut}</b>
              </button>
            ))}
          </div>
        </aside>

        <Graph report={report} files={visibleFiles} selected={selected?.path} showEdges={showEdges} onSelect={setSelectedPath} />

        <DetailPanel report={report} file={selected} />
      </section>

      <section className="bottom">
        <Summary title="Largest files" items={report.project.summary.largestFiles} />
        <Summary title="Most imported" items={report.project.summary.mostImportedFiles} />
        <Summary title="Orphan candidates" items={report.project.summary.orphanCandidates} />
        <div className="jsonPanel">
          <button onClick={() => setRaw((value) => !value)}>{raw ? "Hide" : "Show"} Raw JSON</button>
          {raw && <pre>{JSON.stringify(report, null, 2)}</pre>}
        </div>
      </section>
    </main>
  );
}

function Graph({ report, files, selected, showEdges, onSelect }: { report: RadarReport; files: RadarFile[]; selected?: string; showEdges: boolean; onSelect: (path: string) => void }) {
  const mount = useRef<HTMLDivElement>(null);
  const filePaths = useMemo(() => new Set(files.map((file) => file.path)), [files]);

  useEffect(() => {
    if (!mount.current) return;
    const root = mount.current;
    const width = root.clientWidth;
    const height = root.clientHeight;
    const scene = new THREE.Scene();
    scene.fog = new THREE.Fog(0x071014, 60, 210);
    const camera = new THREE.PerspectiveCamera(55, width / height, 0.1, 1000);
    camera.position.set(0, 0, 115);
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setSize(width, height);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    root.appendChild(renderer.domElement);
    scene.add(new THREE.AmbientLight(0x88aadd, 1.2));
    const light = new THREE.PointLight(0x70ffd8, 35, 180);
    light.position.set(30, 30, 50);
    scene.add(light);

    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    const meshes: THREE.Mesh[] = [];
    const positions = new Map<string, THREE.Vector3>();
    for (const file of files) {
      const p = positionFor(file.path);
      positions.set(file.path, p);
      const size = Math.max(0.8, Math.min(4.5, Math.log(file.lines + 2) / 1.6));
      const mesh = new THREE.Mesh(new THREE.SphereGeometry(size, 18, 18), new THREE.MeshStandardMaterial({ color: colorFor(file), roughness: 0.45, metalness: 0.15 }));
      mesh.position.copy(p);
      mesh.userData.path = file.path;
      if (file.path === selected) mesh.scale.setScalar(1.8);
      scene.add(mesh);
      meshes.push(mesh);
    }

    if (showEdges) {
      const material = new THREE.LineBasicMaterial({ color: 0x496a72, transparent: true, opacity: 0.34 });
      for (const edge of report.graph.edges) {
        if (edge.type !== "imports" || !filePaths.has(edge.source) || !filePaths.has(edge.target)) continue;
        const start = positions.get(edge.source);
        const end = positions.get(edge.target);
        if (!start || !end) continue;
        scene.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints([start, end]), material));
      }
    }

    const onClick = (event: MouseEvent) => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const hit = raycaster.intersectObjects(meshes)[0];
      if (hit?.object.userData.path) onSelect(hit.object.userData.path);
    };
    renderer.domElement.addEventListener("click", onClick);
    let frame = 0;
    const animate = () => {
      frame = requestAnimationFrame(animate);
      scene.rotation.y += 0.0018;
      renderer.render(scene, camera);
    };
    animate();
    return () => {
      cancelAnimationFrame(frame);
      renderer.domElement.removeEventListener("click", onClick);
      root.removeChild(renderer.domElement);
      renderer.dispose();
    };
  }, [files, filePaths, onSelect, report.graph.edges, selected, showEdges]);

  return <div className="graph" ref={mount} />;
}

function DetailPanel({ report, file }: { report: RadarReport; file?: RadarFile }) {
  if (!file) return <aside className="detail">No file selected.</aside>;
  const related = [...file.imports, ...file.importedBy, ...file.nearbyTests].slice(0, 12);
  const context = [
    `File: ${file.path}`,
    `Role: ${file.roles.join(", ")}`,
    `Imports: ${file.imports.join(", ") || "none"}`,
    `Imported by: ${file.importedBy.join(", ") || "none"}`,
    `External packages: ${file.externalPackages.join(", ") || "none"}`,
    `Nearby tests: ${file.nearbyTests.join(", ") || "none"}`,
    `Git activity: commits=${file.git?.commitCount ?? "n/a"}, recent=${file.git?.recentCommitCount ?? "n/a"}, churn=${file.git?.churn ?? "n/a"}`,
    `Coverage: lines=${file.coverage?.lines ?? "n/a"}`,
    `Suggested related files: ${related.join(", ") || "none"}`
  ].join("\n");
  return (
    <aside className="detail">
      <div className="detailHeader">
        <h2>{file.path}</h2>
        <button title="Copy AI context" onClick={() => navigator.clipboard.writeText(context)}>
          <Clipboard size={16} />
        </button>
      </div>
      <div className="chips">{file.roles.map((role) => <span key={role}>{role}</span>)}</div>
      <dl>
        <dt>Lines / bytes</dt><dd>{file.lines} / {file.bytes}</dd>
        <dt>Fan in / out</dt><dd>{file.fanIn} / {file.fanOut}</dd>
        <dt>Imports</dt><dd>{compact(file.imports)}</dd>
        <dt>Imported by</dt><dd>{compact(file.importedBy)}</dd>
        <dt>Packages</dt><dd>{compact(file.externalPackages)}</dd>
        <dt>Git</dt><dd>{file.git ? `${file.git.commitCount ?? 0} commits, ${file.git.recentCommitCount ?? 0} recent, churn ${file.git.churn ?? 0}` : "Unavailable"}</dd>
        <dt>Coverage</dt><dd>{file.coverage?.lines == null ? "Unavailable" : `${file.coverage.lines}% lines`}</dd>
        <dt>Tests</dt><dd>{compact(file.nearbyTests)}</dd>
        <dt>Stories</dt><dd>{compact(file.nearbyStories)}</dd>
        <dt>Signals</dt><dd>{compact(file.signals)}</dd>
      </dl>
      {report.warnings.length > 0 && <p className="warning">{report.warnings[0]}</p>}
    </aside>
  );
}

function State({ title, detail }: { title: string; detail: string }) {
  return <main className="state"><h1>{title}</h1><p>{detail}</p></main>;
}

function Metric({ label, value }: { label: string; value: React.ReactNode }) {
  return <div><span>{label}</span><b>{value}</b></div>;
}

function Summary({ title, items }: { title: string; items: string[] }) {
  return <div className="summary"><h3>{title}</h3>{items.length ? items.map((item) => <p key={item}>{item}</p>) : <p className="muted">None detected</p>}</div>;
}

function compact(items: Array<string | number>) {
  return items.length ? items.slice(0, 10).join(", ") : "None";
}

function positionFor(id: string) {
  const hash = [...id].reduce((acc, char) => (acc * 31 + char.charCodeAt(0)) >>> 0, 7);
  const a = (hash % 628) / 100;
  const b = ((hash >> 8) % 628) / 100;
  const radius = 28 + (hash % 42);
  return new THREE.Vector3(Math.cos(a) * radius, Math.sin(b) * radius * 0.72, Math.sin(a) * Math.cos(b) * radius);
}

function colorFor(file: RadarFile) {
  if (file.roles.includes("test")) return 0xf4c95d;
  if (file.roles.includes("component")) return 0x68e1fd;
  if (file.roles.includes("route")) return 0xff6b8a;
  if (file.roles.includes("config")) return 0xb7f36b;
  if (file.roles.includes("style")) return 0xc99cff;
  return 0x58d68d;
}

createRoot(document.getElementById("root")!).render(<App />);
