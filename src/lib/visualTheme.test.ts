import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { PART_CATEGORIES } from './constants.ts';
import {
  computeCashFlowVisualSegments,
  computeRatioGaugePercent,
  getCategoryVisual,
  getNavTabVisual,
} from './visualTheme.ts';

describe('visualTheme helpers', () => {
  it('assigns deterministic colorful visual styles to every hardware part category', () => {
    const tones = new Set<string>();
    for (const cat of PART_CATEGORIES) {
      const style = getCategoryVisual(cat);
      assert.ok(style.tone);
      assert.ok(style.hex.startsWith('#'));
      assert.ok(style.iconBgClass.includes('bg-gradient-to-br'));
      tones.add(style.tone);
    }
    assert.ok(tones.size >= 6, 'Should distribute categories across multiple distinct color tones');
  });

  it('assigns distinct module visual identity to every sidebar tab', () => {
    const tabs = [
      'dashboard',
      'orders',
      'pelanggan',
      'kebutuhan',
      'catatan',
      'transaksi',
      'laporan',
      'grafik',
      'persediaan',
      'master_part',
      'resep',
      'pc_bekas',
      'pengaturan',
    ];
    for (const tab of tabs) {
      const style = getNavTabVisual(tab);
      assert.ok(style.activeBgClass.length > 0);
      assert.ok(style.iconTileActiveClass.length > 0);
      assert.ok(style.iconTileIdleClass.length > 0);
    }
  });

  it('normalizes financial ratios to 0-100 gauge fill percentages', () => {
    assert.equal(computeRatioGaugePercent('gross_profit_margin', null), 0);
    assert.equal(computeRatioGaugePercent('gross_profit_margin', 35), 50);
    assert.equal(computeRatioGaugePercent('gross_profit_margin', 120), 100);
    assert.equal(computeRatioGaugePercent('net_profit_margin', -10), 0);
    assert.equal(computeRatioGaugePercent('inventory_turnover', 1.25), 50);
  });

  it('computes proportional cash flow visual segments accurately', () => {
    const empty = computeCashFlowVisualSegments({
      currentCash: 0,
      expectedInflows: 0,
      totalOutflows: 0,
    });
    assert.equal(empty.totalPool, 0);
    assert.equal(empty.coverageRatioPct, 100);

    const balanced = computeCashFlowVisualSegments({
      currentCash: 3000,
      expectedInflows: 2000,
      totalOutflows: 5000,
    });
    assert.equal(balanced.cashPct + balanced.inflowsPct + balanced.outflowsPct, 100);
    assert.equal(balanced.cashPct, 30);
    assert.equal(balanced.inflowsPct, 20);
    assert.equal(balanced.outflowsPct, 50);
    assert.equal(balanced.coverageRatioPct, 100);
  });

  it('validates all technology photo and minimalist workspace background presets', async () => {
    const {
      WORKSPACE_BACKGROUND_PRESETS,
      PHOTO_BACKGROUND_PRESETS,
      PATTERN_BACKGROUND_PRESETS,
      isPhotoBackgroundPreset,
      isValidBackgroundPreset,
      getBackgroundPresetMeta,
    } = await import('./backgroundPresets.ts');

    assert.equal(PHOTO_BACKGROUND_PRESETS.length, 4);
    assert.equal(PATTERN_BACKGROUND_PRESETS.length, 4);
    assert.equal(WORKSPACE_BACKGROUND_PRESETS.length, 8);

    for (const preset of WORKSPACE_BACKGROUND_PRESETS) {
      assert.equal(isValidBackgroundPreset(preset.id), true);
      assert.equal(getBackgroundPresetMeta(preset.id).id, preset.id);
      assert.ok(preset.fallbackGradient.length > 0);
      assert.ok(preset.accentHex.startsWith('#'));
      assert.equal(isPhotoBackgroundPreset(preset.id), preset.kind === 'photo');
    }

    assert.equal(isValidBackgroundPreset('invalid_preset'), false);
    assert.equal(isValidBackgroundPreset(null), false);
  });
});
