/**
 * Pragmatic React extraction. Regex-based like the import parser: good
 * enough to draw a component tree, not a semantic analysis. Render edges
 * are only created for tags that match an import binding, which filters
 * out most false positives (TS generics, comparisons).
 */

// A capitalized JSX tag: `<Foo`, `<Foo.Bar`, not preceded by an identifier
// char / `)` / `]` (rejects generics like `useState<Props>` and `Array<T>`),
// and followed by whitespace, `/`, or `>`.
const JSX_TAG_RE = /(?<![\w$)\]])<([A-Z][\w$]*(?:\.[\w$]+)*)(?=[\s/>])/g;
const HOOK_CALL_RE = /\b(use[A-Z][\w$]*)\s*\(/g;

const MAX_HOOKS_PER_FILE = 24;

/** Distinct root identifiers of capitalized JSX tags, e.g. `Foo` for `<Foo.Bar/>`. */
export function extractRenderedComponents(source: string): string[] {
  const names = new Set<string>();
  for (const match of source.matchAll(JSX_TAG_RE)) {
    const root = match[1].split(".")[0];
    // Single letters are almost always type parameters that slipped through.
    if (root.length > 1) names.add(root);
  }
  return [...names];
}

/** Distinct hook names called in the file (`useX(...)`), React built-ins included. */
export function extractHooks(source: string): string[] {
  const names = new Set<string>();
  for (const match of source.matchAll(HOOK_CALL_RE)) {
    names.add(match[1]);
    if (names.size >= MAX_HOOKS_PER_FILE) break;
  }
  return [...names].sort();
}

export const REACT_BUILTIN_HOOKS = new Set([
  "use", "useActionState", "useCallback", "useContext", "useDebugValue", "useDeferredValue",
  "useEffect", "useId", "useImperativeHandle", "useInsertionEffect", "useLayoutEffect",
  "useMemo", "useOptimistic", "useReducer", "useRef", "useState", "useSyncExternalStore",
  "useTransition"
]);
