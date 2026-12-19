import { useEffect, useId, useState, type RefObject } from 'react';
import { buildLiquidGlassMaps, type LiquidGlassMaps } from './liquidGlass';
import styles from './LiquidGlassLayer.module.css';

export { styles as glassStyles };

/**
 * Physical Liquid Glass optical layer (rounded-rectangle SDF + Snell's law
 * displacement + specular rim highlight) for any capsule or rounded-rect
 * container. Render as the first child of an element carrying
 * `glassStyles.glass`.
 */
export function LiquidGlassLayer({
  targetRef,
  radius,
}: {
  targetRef: RefObject<HTMLElement | null>;
  /** Corner radius in CSS pixels; defaults to a capsule (`height / 2`). */
  radius?: number;
}) {
  const filterId = `rp-lg-${useId().replaceAll(':', '')}`;
  const [maps, setMaps] = useState<LiquidGlassMaps>();

  useEffect(() => {
    const el = targetRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const update = () => {
      // Use offsetWidth/offsetHeight (untransformed layout size) so CSS
      // scale() entrance animations never lock in a shrunken glass map.
      const width = el.offsetWidth;
      const height = el.offsetHeight;
      if (width < 1 || height < 1) return;
      const dark = document.documentElement.dataset.theme === 'dark';
      setMaps(buildLiquidGlassMaps(width, height, radius ?? height / 2, dark));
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
  }, [targetRef, radius]);

  if (!maps) return null;

  return (
    <>
      <svg className={styles.filter} aria-hidden="true">
        <defs>
          <filter
            id={filterId}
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
      <span
        className={styles.refract}
        style={{ backdropFilter: `url('#${filterId}')` }}
        aria-hidden="true"
      />
    </>
  );
}
