import { useEffect, useRef, useState } from 'react';
import { buildLiquidGlassMaps, type LiquidGlassMaps } from './liquidGlass';
import styles from './TitleCard.module.css';

interface Props {
  heading: { owner?: string; name: string };
  counts: { lines: number; lengthKm: number };
}

/** The favicon's crossing, in the map's own colours. */
function Mark() {
  return (
    <svg className={styles.mark} viewBox="1.3 1.3 29.4 29.4" aria-hidden="true">
      <g fill="none" strokeLinecap="round" strokeLinejoin="round">
        <path
          stroke="var(--rp-line-conventional)"
          strokeWidth="3"
          d="M10 3v6c0 4 3 7 6 7s6 3 6 7v6"
        />
        <path
          stroke="var(--rp-line-emu)"
          strokeWidth="3.4"
          d="M3 24c7 0 9-8 13-8s6-7 13-7"
        />
      </g>
      <circle
        cx="16"
        cy="16"
        r="3.6"
        strokeWidth="2.2"
        fill="var(--rp-station-fill)"
        stroke="var(--rp-station-stroke)"
      />
    </svg>
  );
}

export function TitleCard({ heading, counts }: Props) {
  const cardRef = useRef<HTMLElement>(null);
  const [maps, setMaps] = useState<LiquidGlassMaps>();

  useEffect(() => {
    const el = cardRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const update = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width < 1 || rect.height < 1) return;
      const dark = document.documentElement.dataset.theme === 'dark';
      setMaps(
        buildLiquidGlassMaps(rect.width, rect.height, rect.height / 2, dark),
      );
    };
    update();
    const resize = new ResizeObserver(update);
    resize.observe(el);
    const theme = new MutationObserver(update);
    theme.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme'],
    });
    return () => {
      resize.disconnect();
      theme.disconnect();
    };
  }, []);

  const figures: [string, string][] = [
    [counts.lines.toLocaleString(), '个路段'],
    [counts.lengthKm.toLocaleString(), 'km'],
  ];

  return (
    <header ref={cardRef} className={styles.card} data-covers-map>
      {maps ? (
        <>
          <svg className={styles.filter} aria-hidden="true">
            <defs>
              <filter
                id="rp-liquid-glass"
                x="0%"
                y="0%"
                width="100%"
                height="100%"
                colorInterpolationFilters="sRGB"
              >
                <feImage
                  href={maps.displacementUrl}
                  x="0"
                  y="0"
                  width={maps.width}
                  height={maps.height}
                  preserveAspectRatio="none"
                  result="dispMap"
                />
                <feDisplacementMap
                  in="SourceGraphic"
                  in2="dispMap"
                  scale={maps.scale}
                  xChannelSelector="R"
                  yChannelSelector="G"
                  result="refracted"
                />
                <feColorMatrix
                  in="refracted"
                  type="saturate"
                  values="1.4"
                  result="saturated"
                />
                <feImage
                  href={maps.specularUrl}
                  x="0"
                  y="0"
                  width={maps.width}
                  height={maps.height}
                  preserveAspectRatio="none"
                  result="specular"
                />
                <feComposite in="specular" in2="saturated" operator="over" />
              </filter>
            </defs>
          </svg>
          <span className={styles.refract} aria-hidden="true" />
        </>
      ) : null}
      <Mark />
      <div className={styles.body}>
        <h1>
          {heading.owner ? (
            <>
              <span className={styles.owner}>{heading.owner}</span>{' '}
            </>
          ) : null}
          {heading.name}
        </h1>
        <p className={styles.figures}>
          {figures.map(([value, unit]) => (
            <span key={unit}>
              <strong>{value}</strong> {unit}
            </span>
          ))}
        </p>
      </div>
    </header>
  );
}
