import { useEffect, useRef } from 'react';
import Chart, { type ChartConfiguration, type Plugin } from 'chart.js/auto';
import type { BuiltChartResult } from '../lib/chartBuilder.ts';
import type { ChartConfigData } from '../db/schema.ts';
import { useLanguage } from './LanguageContext.tsx';

interface ChartCanvasProps {
  built: BuiltChartResult;
  chartType: ChartConfigData['chartType'];
  source: ChartConfigData['source'];
  showLabels: boolean;
  currencySymbol: string;
  isDark?: boolean;
  heightClass?: string;
  onExposeCanvas?: (canvas: HTMLCanvasElement | null) => void;
}

const COUNT_SOURCES = new Set(['jumlah_stok', 'pergerakan_part', 'pemakaian_part']);

export function exportChartCanvasPng(canvas: HTMLCanvasElement | null, filename: string, isDark = true) {
  if (!canvas) return;
  const exportCanvas = document.createElement('canvas');
  exportCanvas.width = canvas.width;
  exportCanvas.height = canvas.height;
  const ctx = exportCanvas.getContext('2d');
  if (!ctx) return;

  ctx.fillStyle = isDark ? '#161C2B' : '#FFFFFF';
  ctx.fillRect(0, 0, exportCanvas.width, exportCanvas.height);
  ctx.drawImage(canvas, 0, 0);

  const link = document.createElement('a');
  link.download = `${filename.replace(/[^a-z0-9_-]+/gi, '_').toLowerCase()}.png`;
  link.href = exportCanvas.toDataURL('image/png', 1.0);
  link.click();
}

export function ChartCanvas({
  built,
  chartType,
  source,
  showLabels,
  currencySymbol,
  isDark = true,
  heightClass = 'h-72',
  onExposeCanvas,
}: ChartCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const chartRef = useRef<Chart | null>(null);
  const { lang, tx, formatMoney, formatNum } = useLanguage();

  const isCount = COUNT_SOURCES.has(source);
  const formatVal = (val: number) =>
    isCount ? formatNum(val) : formatMoney(val, currencySymbol);

  useEffect(() => {
    if (onExposeCanvas) {
      onExposeCanvas(built.isEmpty ? null : canvasRef.current);
    }
  }, [built.isEmpty, onExposeCanvas]);

  useEffect(() => {
    if (built.isEmpty || !canvasRef.current) {
      if (chartRef.current) {
        chartRef.current.destroy();
        chartRef.current = null;
      }
      return;
    }

    if (chartRef.current) {
      chartRef.current.destroy();
      chartRef.current = null;
    }

    const isPieLike = chartType === 'pie' || chartType === 'doughnut';
    const isHorizontal = chartType === 'horizontal_bar';
    const isStacked = chartType === 'stacked_bar';
    const jsType: ChartConfiguration['type'] =
      chartType === 'area'
        ? 'line'
        : chartType === 'stacked_bar' || chartType === 'horizontal_bar'
          ? 'bar'
          : chartType;

    const textColor = isDark ? '#94A3B8' : '#475569';
    const gridColor = isDark ? 'rgba(148, 163, 184, 0.12)' : 'rgba(15, 23, 42, 0.08)';
    const labelTextColor = isDark ? '#E2E8F0' : '#0F172A';

    const valueLabelPlugin: Plugin = {
      id: 'pcbsValueLabels',
      afterDatasetsDraw(chart) {
        if (!showLabels) return;
        const { ctx } = chart;
        ctx.save();
        ctx.font = '600 11px -apple-system, BlinkMacSystemFont, "SF Pro Text", "Inter", system-ui, sans-serif';
        ctx.fillStyle = labelTextColor;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';

        chart.data.datasets.forEach((dataset, dsIdx) => {
          const meta = chart.getDatasetMeta(dsIdx);
          if (meta.hidden) return;
          meta.data.forEach((el, idx) => {
            const raw = Number(dataset.data[idx] ?? 0);
            if (!Number.isFinite(raw) || raw === 0) return;
            const pos = el.tooltipPosition(false);
            if (pos.x == null || pos.y == null) return;
            const text = formatVal(raw);
            if (isPieLike) {
              ctx.fillStyle = '#FFFFFF';
              ctx.fillText(text, pos.x, pos.y);
            } else if (isHorizontal) {
              ctx.textAlign = 'left';
              ctx.fillStyle = labelTextColor;
              ctx.fillText(text, pos.x + 6, pos.y);
            } else {
              ctx.fillStyle = labelTextColor;
              ctx.fillText(text, pos.x, Math.max(12, pos.y - 10));
            }
          });
        });
        ctx.restore();
      },
    };

    const config: ChartConfiguration = {
      type: jsType,
      data: {
        labels: built.labels,
        datasets: built.datasets.map((ds) => ({
          ...ds,
          borderRadius: jsType === 'bar' ? 6 : 0,
          pointRadius: jsType === 'line' ? 4 : undefined,
          pointHoverRadius: jsType === 'line' ? 6 : undefined,
        })),
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        indexAxis: isHorizontal ? 'y' : 'x',
        animation: { duration: 480, easing: 'easeOutQuart' },
        plugins: {
          legend: {
            display: built.datasets.length > 1 || isPieLike,
            position: isPieLike ? 'bottom' : 'top',
            labels: {
              color: textColor,
              boxWidth: 14,
              padding: 16,
              font: {
                family: '-apple-system, BlinkMacSystemFont, "SF Pro Text", "Inter", system-ui, sans-serif',
                size: 13,
              },
            },
          },
          tooltip: {
            backgroundColor: isDark ? '#0F172A' : '#1E293B',
            titleColor: '#F8FAFC',
            bodyColor: '#E2E8F0',
            borderColor: '#334155',
            borderWidth: 1,
            padding: 10,
            callbacks: {
              label(ctx) {
                const parsedObj = ctx.parsed as unknown as { x?: number; y?: number } | number;
                const rawVal =
                  typeof parsedObj === 'number'
                    ? parsedObj
                    : isHorizontal
                      ? parsedObj?.x
                      : parsedObj?.y;
                return ` ${ctx.dataset.label || ''}: ${formatVal(Number(rawVal ?? 0))}`;
              },
            },
          },
        },
        scales: isPieLike
          ? undefined
          : {
              x: {
                stacked: isStacked,
                grid: { color: isHorizontal ? gridColor : 'transparent' },
                ticks: {
                  color: textColor,
                  font: {
                    family: '-apple-system, BlinkMacSystemFont, "SF Pro Display", "Inter", system-ui, sans-serif',
                    size: 12,
                  },
                  callback(value) {
                    if (isHorizontal) {
                      return formatVal(Number(value));
                    }
                    return this.getLabelForValue(Number(value));
                  },
                },
              },
              y: {
                stacked: isStacked,
                grid: { color: isHorizontal ? 'transparent' : gridColor },
                ticks: {
                  color: textColor,
                  font: {
                    family: '-apple-system, BlinkMacSystemFont, "SF Pro Display", "Inter", system-ui, sans-serif',
                    size: 12,
                  },
                  callback(value) {
                    if (isHorizontal) {
                      return this.getLabelForValue(Number(value));
                    }
                    return formatVal(Number(value));
                  },
                },
              },
            },
      },
      plugins: [valueLabelPlugin],
    };

    chartRef.current = new Chart(canvasRef.current, config);
    return () => {
      if (chartRef.current) {
        chartRef.current.destroy();
        chartRef.current = null;
      }
    };
  }, [built, chartType, source, showLabels, currencySymbol, isDark, lang]);

  if (built.isEmpty) {
    return (
      <div
        className={`${heightClass} flex flex-col items-center justify-center rounded-lg border border-dashed border-slate-300 dark:border-[#232C40] bg-slate-50/50 dark:bg-[#0F141F]/60 px-4 text-center`}
      >
        <p className="text-sm font-medium text-slate-500 dark:text-slate-400">
          {tx('Belum ada data untuk periode ini', 'No data available for this period')}
        </p>
        <p className="mt-1 text-xs text-slate-400 dark:text-slate-500">
          {tx(
            'Ubah rentang tanggal atau catat transaksi baru untuk menampilkan grafik.',
            'Adjust the date range or record new transactions to display this chart.'
          )}
        </p>
      </div>
    );
  }

  return (
    <div className={`relative w-full ${heightClass}`}>
      <canvas ref={canvasRef} data-testid="chart-canvas" />
    </div>
  );
}
