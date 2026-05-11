import { useState, useEffect, useRef } from "react";
import type { ReactElement } from "react";

interface IconCloudProps {
  icons: ReactElement[];
}

function fibonacciSphere(n: number, radius: number) {
  const phi = Math.PI * (Math.sqrt(5) - 1);
  return Array.from({ length: n }, (_, i) => {
    const y = 1 - (i / (n - 1)) * 2;
    const r = Math.sqrt(1 - y * y);
    const theta = phi * i;
    return { x: Math.cos(theta) * r * radius, y: y * radius, z: Math.sin(theta) * r * radius };
  });
}

function rotateY(p: { x: number; y: number; z: number }, a: number) {
  const cos = Math.cos(a);
  const sin = Math.sin(a);
  return { x: p.x * cos + p.z * sin, y: p.y, z: -p.x * sin + p.z * cos };
}

function rotateX(p: { x: number; y: number; z: number }, a: number) {
  const cos = Math.cos(a);
  const sin = Math.sin(a);
  return { x: p.x, y: p.y * cos - p.z * sin, z: p.y * sin + p.z * cos };
}

const TILT = (8 * Math.PI) / 180;
const RADIUS = 130;
const SIZE = 320;
const CENTER = SIZE / 2;

export function IconCloud({ icons }: IconCloudProps) {
  const base = useRef(fibonacciSphere(icons.length, RADIUS));
  const angleRef = useRef(0);
  const lastRef = useRef(0);
  const rafRef = useRef<number>(0);
  const [angle, setAngle] = useState(0);

  useEffect(() => {
    const tick = (time: number) => {
      const delta = time - lastRef.current;
      lastRef.current = time;
      angleRef.current += delta * 0.00065;
      setAngle(angleRef.current);
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafRef.current);
  }, []);

  const projected = base.current.map((p, i) => {
    const ry = rotateY(p, angle);
    const rx = rotateX(ry, TILT);
    const depth = (rx.z + RADIUS) / (RADIUS * 2); // 0=back, 1=front
    return { x: rx.x + CENTER, y: rx.y + CENTER, depth, i };
  });

  projected.sort((a, b) => a.depth - b.depth);

  return (
    <div style={{ width: SIZE, height: SIZE, position: "relative" }}>
      {projected.map(({ x, y, depth, i }) => {
        const scale = 0.55 + depth * 0.9;
        const isFront = depth > 0.5;
        const opacity = isFront ? 1 : 0.32 + depth * 0.36;
        const goldHex = "#C9A84C";

        return (
          <div
            key={i}
            style={{
              position: "absolute",
              left: x,
              top: y,
              transform: `translate(-50%, -50%) scale(${scale})`,
              opacity,
              color: goldHex,
              filter: depth > 0.7 ? "drop-shadow(0 0 5px rgba(201,168,76,0.5))" : "none",
              zIndex: Math.round(depth * 100),
            }}
          >
            {icons[i]}
          </div>
        );
      })}
    </div>
  );
}
