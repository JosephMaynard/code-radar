import { OrbitControls, PointerLockControls } from "@react-three/drei";
import { useFrame, useThree } from "@react-three/fiber";
import { easing } from "maath";
import { useEffect, useRef } from "react";
import * as THREE from "three";
import type { OrbitControls as OrbitControlsImpl } from "three-stdlib";
import { useRadar } from "../state/store";

const forward = new THREE.Vector3();
const right = new THREE.Vector3();
const movement = new THREE.Vector3();
const centerVector = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);

/**
 * Orbit for everyone, WASD for the gamers, and a rescue line for the
 * lost: reset/fly-to goals ease the camera home, and drifting far past
 * the scene raises a "reset view" toast.
 */
export function CameraRig() {
  const { camera } = useThree();
  const controlsRef = useRef<OrbitControlsImpl>(null);
  const keys = useRef(new Set<string>());
  const wasLost = useRef(false);

  const cameraMode = useRadar((s) => s.cameraMode);
  const cameraGoal = useRadar((s) => s.cameraGoal);
  const clearCameraGoal = useRadar((s) => s.clearCameraGoal);
  const sceneRadius = useRadar((s) => s.sceneRadius);
  const center = useRadar((s) => s.center);
  const setCameraMode = useRadar((s) => s.setCameraMode);
  const setFlyLocked = useRadar((s) => s.setFlyLocked);
  const showToast = useRadar((s) => s.showToast);
  const clearToast = useRadar((s) => s.clearToast);
  const setGoal = useRadar((s) => s.setGoal);

  useEffect(() => {
    const down = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable)) return;
      keys.current.add(event.key.toLowerCase());
    };
    const up = (event: KeyboardEvent) => keys.current.delete(event.key.toLowerCase());
    const blur = () => keys.current.clear();
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", blur);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", blur);
    };
  }, []);

  // User grabbing the orbit controls interrupts any fly-to in progress.
  useEffect(() => {
    const controls = controlsRef.current;
    if (!controls) return;
    const onStart = () => clearCameraGoal();
    controls.addEventListener("start", onStart);
    return () => controls.removeEventListener("start", onStart);
  }, [clearCameraGoal, cameraMode]);

  useFrame((state, delta) => {
    const controls = controlsRef.current;
    const goal = useRadar.getState().cameraGoal;

    // WASD/QE movement works in both modes; Shift is boost.
    const pressed = keys.current;
    const moveZ = (pressed.has("w") ? 1 : 0) - (pressed.has("s") ? 1 : 0);
    const moveX = (pressed.has("d") ? 1 : 0) - (pressed.has("a") ? 1 : 0);
    const moveY = (pressed.has("e") ? 1 : 0) - (pressed.has("q") ? 1 : 0);
    if (moveZ !== 0 || moveX !== 0 || moveY !== 0) {
      camera.getWorldDirection(forward);
      right.crossVectors(forward, UP).normalize();
      movement
        .set(0, 0, 0)
        .addScaledVector(forward, moveZ)
        .addScaledVector(right, moveX)
        .addScaledVector(UP, moveY);
      const speed = Math.max(20, sceneRadius) * (pressed.has("shift") ? 1.6 : 0.55);
      movement.multiplyScalar(speed * delta);
      camera.position.add(movement);
      if (cameraMode === "orbit" && controls) controls.target.add(movement);
      if (goal) clearCameraGoal();
    }

    // Ease towards a reset/fly-to goal.
    if (goal) {
      easing.damp3(camera.position, goal.position, 0.35, delta);
      let arrived = camera.position.distanceTo(new THREE.Vector3(...goal.position)) < 0.5;
      if (controls) {
        easing.damp3(controls.target, goal.target, 0.35, delta);
        arrived = arrived && controls.target.distanceTo(new THREE.Vector3(...goal.target)) < 0.5;
      }
      if (arrived) clearCameraGoal();
    }

    // Lost-in-the-void detection, throttled by frame count.
    if (state.clock.elapsedTime % 1 < delta) {
      centerVector.set(center[0], center[1], center[2]);
      const distance = camera.position.distanceTo(centerVector);
      const lost = distance > Math.max(420, sceneRadius * 7);
      if (lost && !wasLost.current) {
        showToast("Lost in the void? Press R or tap Reset to return to the radar.", "reset");
      } else if (!lost && wasLost.current && useRadar.getState().toast?.action === "reset") {
        clearToast();
      }
      wasLost.current = lost;
    }
  });

  return (
    <>
      {cameraMode === "orbit" && (
        <OrbitControls
          ref={controlsRef}
          makeDefault
          enableDamping
          dampingFactor={0.08}
          rotateSpeed={0.55}
          minDistance={3}
          maxDistance={Math.max(600, sceneRadius * 10)}
        />
      )}
      {cameraMode === "fly" && (
        <PointerLockControls
          selector="#fly-capture"
          onLock={() => setFlyLocked(true)}
          onUnlock={() => {
            setFlyLocked(false);
            setCameraMode("orbit");
            // Aim the orbit pivot just ahead of the camera so the view
            // does not snap back to the scene centre on re-entry.
            camera.getWorldDirection(forward);
            const ahead = camera.position.clone().addScaledVector(forward, Math.max(20, sceneRadius * 0.4));
            setGoal(
              [camera.position.x, camera.position.y, camera.position.z],
              [ahead.x, ahead.y, ahead.z]
            );
          }}
        />
      )}
    </>
  );
}
