import { createRoot } from "react-dom/client";
import App from "./App";
import { useRadar } from "./state/store";
import "./styles.css";

// Console/debug handle: window.__radar.getState() in devtools.
(window as unknown as { __radar: typeof useRadar }).__radar = useRadar;

createRoot(document.getElementById("root")!).render(<App />);
