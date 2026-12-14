import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { ImageDiff, ImageDiffSide } from '../../types';

export function ImageDiffPreview({ before, after }: ImageDiff) {
  const { t } = useTranslation('repo');
  return (
    <div className="grid flex-1 min-h-0 grid-cols-2 divide-x divide-gray-200 dark:divide-gray-800 font-sans">
      <PreviewSide side={before} label={t('diff.image.before')} />
      <PreviewSide side={after} label={t('diff.image.after')} />
    </div>
  );
}

function PreviewSide({ side, label }: { side: ImageDiffSide | null; label: string }) {
  const { t } = useTranslation('repo');
  const [result, setResult] = useState<{ src: string; dimensions: string | null } | null>(null);
  const src = side?.status === 'ready' ? side.src : undefined;
  const currentResult = result?.src === src ? result : null;
  const showImage = src && (!currentResult || currentResult.dimensions);

  return (
    <section aria-label={label} className="flex min-h-0 min-w-0 flex-col">
      <div className="flex h-8 shrink-0 items-center justify-between gap-2 border-b border-gray-200 bg-gray-50 px-3 text-gray-600 dark:border-gray-800 dark:bg-gray-800/60 dark:text-gray-300">
        <h3 className="font-medium">{label}</h3>
        {currentResult?.dimensions && (
          <span className="font-mono text-[10px] tabular-nums">{currentResult.dimensions}</span>
        )}
      </div>
      <div className="min-h-0 flex-1 p-3">
        {showImage ? (
          <div className="flex h-full items-center justify-center overflow-hidden rounded bg-gray-50 dark:bg-gray-950/50">
            {/* SVGs use the browser's restricted image context. */}
            <img
              src={src}
              alt={label}
              className="block max-h-full max-w-full object-contain bg-white bg-[repeating-conic-gradient(#e5e7eb_0%_25%,transparent_0%_50%)] bg-size-[16px_16px] dark:bg-gray-900 dark:bg-[repeating-conic-gradient(#1f2937_0%_25%,transparent_0%_50%)]"
              onLoad={({ currentTarget }) => setResult({
                src,
                dimensions: `${currentTarget.naturalWidth} × ${currentTarget.naturalHeight}`,
              })}
              onError={() => setResult({ src, dimensions: null })}
            />
          </div>
        ) : (
          <div className="grid h-full place-items-center rounded border border-dashed border-gray-200 px-3 text-center text-gray-500 dark:border-gray-700 dark:text-gray-400">
            {!side
              ? t('diff.image.missing')
              : side.status === 'tooLarge'
                ? t('diff.image.tooLarge')
                : t('diff.image.unavailable')}
          </div>
        )}
      </div>
    </section>
  );
}
