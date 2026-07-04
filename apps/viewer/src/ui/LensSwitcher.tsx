import { useRadar, type Lens } from "../state/store";

const LENSES: Array<{ id: Lens; label: string; hint: string }> = [
  { id: "structure", label: "Structure", hint: "Roles and imports (1)" },
  { id: "activity", label: "Activity", hint: "Git recency and churn (2)" },
  { id: "coverage", label: "Coverage", hint: "Test coverage from LCOV (3)" },
  { id: "cycles", label: "Cycles", hint: "Circular imports (4)" },
  { id: "react", label: "React", hint: "Components, hooks, stores (5)" }
];

export function LensSwitcher() {
  const lens = useRadar((s) => s.lens);
  const setLens = useRadar((s) => s.setLens);
  return (
    <nav className="lensSwitcher panel" aria-label="Lens">
      {LENSES.map((item) => (
        <button
          key={item.id}
          className={item.id === lens ? "active" : ""}
          title={item.hint}
          onClick={() => setLens(item.id)}
        >
          {item.label}
        </button>
      ))}
    </nav>
  );
}
