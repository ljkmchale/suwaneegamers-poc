import type { CSSProperties } from "react";
import styles from "./homeChristmas.module.css";

const frameUrl = "/media/images/home-dragon-cinematic/christmas-title-corners.webp";
const periods = [1, 4 / 3, 2, 4];
const stars = [
  [16, 42, 11], [20, 65, 9], [26, 33, 8], [34, 69, 12], [42, 33, 12],
  [47, 67, 8], [55, 33, 7], [62, 67, 9], [68, 32, 13], [74, 68, 11],
  [80, 34, 9], [83, 57, 12], [84, 73, 7], [8, 25, 9], [15, 11, 9],
  [25, 10, 8], [75, 12, 9], [90, 29, 9], [94, 20, 8], [9, 83, 8], [91, 83, 9],
];

function makeSparkles() {
  let seed = 2026;
  function sample() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  }
  function sparkle(x: number, y: number, diameter: number, star: boolean) {
    const style = {
      left: `${x}%`,
      top: `${y}%`,
      "--diameter": `${diameter}px`,
      "--time": `${periods[Math.floor(sample() * periods.length)]}s`,
      "--phase": `${-sample() * 4}s`,
    } as CSSProperties;
    return { className: star ? styles.star : styles.dust, style };
  }
  const dust = Array.from({ length: 88 }, (_, index) =>
    sparkle(13 + sample() * 74, index % 2 ? 60 + sample() * 18 : 26 + sample() * 15,
      1 + sample() * 1.8, false));
  return [...dust, ...stars.map(([x, y, size]) => sparkle(x, y, size, true))];
}

const sparkles = makeSparkles();

export function ChristmasTitleDecoration() {
  return (
    <>
      <span aria-hidden="true" className={styles.titleFrame} style={{ backgroundImage: `url(${frameUrl})` }} />
      <span aria-hidden="true" className={styles.titleSparkles}>
        {sparkles.map(({ className, style }, index) => (
          <i key={index} className={className} style={style} />
        ))}
      </span>
    </>
  );
}
