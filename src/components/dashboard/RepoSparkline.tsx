import React from 'react';
import { useTranslation } from 'react-i18next';
import { Tooltip } from '../common/Tooltip';

interface RepoSparklineProps {
  buckets?: number[];
}

export const RepoSparkline = React.memo(function RepoSparkline({ buckets }: RepoSparklineProps) {
  const { t } = useTranslation('dashboard');
  if (!buckets || buckets.length === 0) return null;

  const total = buckets.reduce((acc, v) => acc + v, 0);
  const maxVal = Math.max(1, ...buckets);
  const width = 76;
  const height = 16;
  const count = buckets.length;
  const stepX = count > 1 ? width / (count - 1) : width;

  const points = buckets
    .map((val, idx) => {
      const x = Number((idx * stepX).toFixed(1));
      const y = Number((height - 2 - (val / maxVal) * (height - 4)).toFixed(1));
      return `${x},${y}`;
    })
    .join(' ');

  const areaPoints = `0,${height} ${points} ${width},${height}`;

  return (
    <Tooltip content={t('card.sparklineTooltip', { total })}>
      <div className="inline-flex items-center gap-1.5 text-teal-600 dark:text-teal-400 shrink-0">
        <svg
          width={width}
          height={height}
          viewBox={`0 0 ${width} ${height}`}
          className="overflow-visible"
          aria-hidden="true"
        >
          {total > 0 ? (
            <>
              <polygon points={areaPoints} fill="currentColor" fillOpacity={0.14} />
              <polyline
                fill="none"
                stroke="currentColor"
                strokeWidth="1.4"
                strokeLinecap="round"
                strokeLinejoin="round"
                points={points}
              />
            </>
          ) : (
            <line
              x1={0}
              y1={height - 2}
              x2={width}
              y2={height - 2}
              stroke="currentColor"
              strokeOpacity={0.25}
              strokeWidth="1"
              strokeDasharray="2 2"
            />
          )}
        </svg>
        <span className="text-[10px] font-mono tabular-nums text-gray-400 dark:text-gray-500">
          {total > 0 ? `${total}/14d` : t('card.sparklineDormant')}
        </span>
      </div>
    </Tooltip>
  );
});
