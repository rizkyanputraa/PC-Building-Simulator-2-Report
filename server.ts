import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import * as dotenv from 'dotenv';
import { requireAuth, type AuthRequest } from './src/middleware/auth.ts';
import {
  addNeedsItemForUser,
  addNoteForUser,
  addServiceCategoryForUser,
  addServiceTaskPresetForUser,
  addToCartForUser,
  adjustPartStockForUser,
  advanceDayForUser,
  cancelBuildBatchForUser,
  cancelPendingDeliveryForUser,
  checkoutCartForUser,
  clearCartForUser,
  completeServiceOrderForUser,
  createSaveSlotForUser,
  createServiceOrderForUser,
  createTransactionForUser,
  deleteChartForUser,
  deleteNeedsItemForUser,
  deleteNoteForUser,
  deleteRecipeForUser,
  deleteSaveSlotForUser,
  deleteServiceCategoryForUser,
  deleteServiceOrderForUser,
  deleteServiceTaskPresetForUser,
  deleteShopListingForUser,
  deleteTransactionForUser,
  duplicateBuildBatchForUser,
  fulfillNeedsItemForUser,
  getWorkshopStateForUser,
  importBackupSlotForUser,
  instantiateRecipeForUser,
  listBuildOnShopForUser,
  listUsedPcOnShopForUser,
  removeCartItemForUser,
  renameSaveSlotForUser,
  restoreSlotSnapshotForUser,
  saveChartForUser,
  saveRecipeForUser,
  seedDemoForUser,
  sellMultipleShopListingsForUser,
  sellShopListingForUser,
  setupInitialCapitalForUser,
  updateCartItemForUser,
  updateChartOrderOrPinForUser,
  updateNeedsItemMetaForUser,
  updateNoteForUser,
  updateServiceOrderForUser,
  updateSettingsForUser,
  updateShopListingPriceForUser,
  updateTransactionForUser,
  updateUsedPcForUser,
  upsertPartForUser,
} from './src/db/workshopRepo.ts';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
app.use(express.json({ limit: '5mb' }));

function getSlotId(req: AuthRequest): number | undefined {
  const rawHeader = req.headers['x-workshop-slot-id'];
  const rawQuery = req.query.slotId;
  const raw = Array.isArray(rawHeader) ? rawHeader[0] : rawHeader ?? rawQuery;
  if (raw == null || raw === '') return undefined;
  const parsed = Number(raw);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : undefined;
}

app.get('/api/health', (_req, res) => {
  res.json({ ok: true });
});

app.get('/api/workshop/state', requireAuth, async (req: AuthRequest, res) => {
  try {
    const state = await getWorkshopStateForUser(req.dbUserId!, getSlotId(req));
    res.json(state);
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Gagal memuat data.' });
  }
});

app.post('/api/workshop/slots', requireAuth, async (req: AuthRequest, res) => {
  try {
    const name = String(req.body?.name || '');
    const mode = req.body?.mode === 'demo' ? 'demo' : 'fresh';
    const state = await createSaveSlotForUser(req.dbUserId!, name, mode);
    res.json(state);
  } catch (err: any) {
    res.status(400).json({ error: err.message || 'Gagal membuat slot pembukuan.' });
  }
});

app.patch('/api/workshop/slots/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    const slotId = Number(req.params.id);
    const name = String(req.body?.name || '');
    const state = await renameSaveSlotForUser(req.dbUserId!, slotId, name, getSlotId(req));
    res.json(state);
  } catch (err: any) {
    res.status(400).json({ error: err.message || 'Gagal mengganti nama slot.' });
  }
});

app.delete('/api/workshop/slots/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    const slotId = Number(req.params.id);
    const state = await deleteSaveSlotForUser(req.dbUserId!, slotId, getSlotId(req));
    res.json(state);
  } catch (err: any) {
    res.status(400).json({ error: err.message || 'Gagal menghapus slot pembukuan.' });
  }
});

app.post('/api/workshop/seed-demo', requireAuth, async (req: AuthRequest, res) => {
  try {
    const state = await seedDemoForUser(req.dbUserId!, getSlotId(req));
    res.json(state);
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Gagal memuat data contoh.' });
  }
});

app.post('/api/workshop/slots/restore', requireAuth, async (req: AuthRequest, res) => {
  try {
    const snapshot = req.body?.state;
    if (!snapshot || typeof snapshot !== 'object') {
      res.status(400).json({ error: 'Data snapshot tidak valid.' });
      return;
    }
    const state = await restoreSlotSnapshotForUser(req.dbUserId!, snapshot, getSlotId(req));
    res.json(state);
  } catch (err: any) {
    res.status(400).json({ error: err.message || 'Gagal memulihkan slot pembukuan.' });
  }
});

app.post('/api/workshop/slots/import', requireAuth, async (req: AuthRequest, res) => {
  try {
    const name = String(req.body?.name || '');
    const importedState = req.body?.state;
    if (!importedState || typeof importedState !== 'object') {
      res.status(400).json({ error: 'Data backup tidak valid.' });
      return;
    }
    const state = await importBackupSlotForUser(req.dbUserId!, name, importedState);
    res.json(state);
  } catch (err: any) {
    res.status(400).json({ error: err.message || 'Gagal mengimpor backup ke slot baru.' });
  }
});

app.post('/api/workshop/initial-capital', requireAuth, async (req: AuthRequest, res) => {
  try {
    const { amount, date, shopName, currencySymbol } = req.body;
    const state = await setupInitialCapitalForUser(
      req.dbUserId!,
      Number(amount),
      date,
      shopName,
      currencySymbol,
      getSlotId(req)
    );
    res.json(state);
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Gagal menyimpan modal awal.' });
  }
});

app.post('/api/workshop/transactions', requireAuth, async (req: AuthRequest, res) => {
  try {
    const state = await createTransactionForUser(req.dbUserId!, req.body, getSlotId(req));
    res.json(state);
  } catch (err: any) {
    res.status(400).json({ error: err.message || 'Gagal mencatat transaksi.' });
  }
});

app.patch('/api/workshop/transactions/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    const txId = Number(req.params.id);
    const state = await updateTransactionForUser(req.dbUserId!, txId, req.body, getSlotId(req));
    res.json(state);
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Gagal memperbarui transaksi.' });
  }
});

app.delete('/api/workshop/transactions/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    const txId = Number(req.params.id);
    const state = await deleteTransactionForUser(req.dbUserId!, txId, getSlotId(req));
    res.json(state);
  } catch (err: any) {
    res.status(400).json({ error: err.message || 'Gagal menghapus transaksi.' });
  }
});

app.patch('/api/workshop/used-pcs/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    const usedPcId = Number(req.params.id);
    const state = await updateUsedPcForUser(req.dbUserId!, usedPcId, req.body, getSlotId(req));
    res.json(state);
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Gagal memperbarui status PC bekas.' });
  }
});

app.post('/api/workshop/shop-listings/from-build', requireAuth, async (req: AuthRequest, res) => {
  try {
    const state = await listBuildOnShopForUser(req.dbUserId!, req.body, getSlotId(req));
    res.json(state);
  } catch (err: any) {
    res.status(400).json({ error: err.message || 'Gagal memajang PC rakitan di toko.' });
  }
});

app.post('/api/workshop/shop-listings/from-used-pc', requireAuth, async (req: AuthRequest, res) => {
  try {
    const state = await listUsedPcOnShopForUser(req.dbUserId!, req.body, getSlotId(req));
    res.json(state);
  } catch (err: any) {
    res.status(400).json({ error: err.message || 'Gagal memajang PC bekas di toko.' });
  }
});

app.patch('/api/workshop/shop-listings/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    const listingId = Number(req.params.id);
    const state = await updateShopListingPriceForUser(
      req.dbUserId!,
      listingId,
      Number(req.body?.listingPrice),
      getSlotId(req)
    );
    res.json(state);
  } catch (err: any) {
    res.status(400).json({ error: err.message || 'Gagal mengubah harga pajangan.' });
  }
});

app.delete('/api/workshop/shop-listings/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    const listingId = Number(req.params.id);
    const state = await deleteShopListingForUser(req.dbUserId!, listingId, getSlotId(req));
    res.json(state);
  } catch (err: any) {
    res.status(400).json({ error: err.message || 'Gagal menarik unit dari pajangan.' });
  }
});

app.post('/api/workshop/shop-listings/sell-batch', requireAuth, async (req: AuthRequest, res) => {
  try {
    const items = Array.isArray(req.body?.items) ? req.body.items : [];
    const date = typeof req.body?.date === 'string' ? req.body.date : undefined;
    const state = await sellMultipleShopListingsForUser(
      req.dbUserId!,
      items,
      date,
      getSlotId(req)
    );
    res.json(state);
  } catch (err: any) {
    res.status(400).json({ error: err.message || 'Gagal mencatat penjualan unit pajangan.' });
  }
});

app.post('/api/workshop/shop-listings/:id/sell', requireAuth, async (req: AuthRequest, res) => {
  try {
    const listingId = Number(req.params.id);
    const state = await sellShopListingForUser(
      req.dbUserId!,
      listingId,
      req.body || {},
      getSlotId(req)
    );
    res.json(state);
  } catch (err: any) {
    res.status(400).json({ error: err.message || 'Gagal mencatat penjualan unit pajangan.' });
  }
});

app.post('/api/workshop/parts', requireAuth, async (req: AuthRequest, res) => {
  try {
    const state = await upsertPartForUser(req.dbUserId!, req.body, getSlotId(req));
    res.json(state);
  } catch (err: any) {
    res.status(400).json({ error: err.message || 'Gagal menyimpan Master Part.' });
  }
});

app.post('/api/workshop/parts/:id/adjust-stock', requireAuth, async (req: AuthRequest, res) => {
  try {
    const partId = Number(req.params.id);
    const { newStock, reason, date } = req.body;
    const state = await adjustPartStockForUser(
      req.dbUserId!,
      partId,
      Number(newStock),
      reason,
      date,
      getSlotId(req)
    );
    res.json(state);
  } catch (err: any) {
    res.status(400).json({ error: err.message || 'Gagal melakukan koreksi stok.' });
  }
});

app.post('/api/workshop/needs', requireAuth, async (req: AuthRequest, res) => {
  try {
    const state = await addNeedsItemForUser(req.dbUserId!, req.body, getSlotId(req));
    res.json(state);
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Gagal menambahkan kebutuhan part.' });
  }
});

app.post('/api/workshop/needs/:id/fulfill', requireAuth, async (req: AuthRequest, res) => {
  try {
    const needsId = Number(req.params.id);
    const { decision, buyPrice, date, usageContext, buyQty } = req.body;
    const state = await fulfillNeedsItemForUser(
      req.dbUserId!,
      needsId,
      decision,
      buyPrice,
      date,
      usageContext,
      buyQty != null ? Number(buyQty) : undefined,
      getSlotId(req)
    );
    res.json(state);
  } catch (err: any) {
    res.status(400).json({ error: err.message || 'Gagal memproses kebutuhan part.' });
  }
});

app.patch('/api/workshop/needs/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    const needsId = Number(req.params.id);
    const { jobType, customerLabel, usedPcId, orderId, qty } = req.body;
    const state = await updateNeedsItemMetaForUser(
      req.dbUserId!,
      needsId,
      {
        jobType,
        customerLabel,
        usedPcId,
        orderId,
        ...(qty !== undefined ? { qty: Number(qty) } : {}),
      },
      getSlotId(req)
    );
    res.json(state);
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Gagal memperbarui item kebutuhan.' });
  }
});

app.delete('/api/workshop/needs/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    const needsId = Number(req.params.id);
    const state = await deleteNeedsItemForUser(req.dbUserId!, needsId, getSlotId(req));
    res.json(state);
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Gagal menghapus kebutuhan part.' });
  }
});

app.post('/api/workshop/recipes', requireAuth, async (req: AuthRequest, res) => {
  try {
    const state = await saveRecipeForUser(req.dbUserId!, req.body, getSlotId(req));
    res.json(state);
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Gagal menyimpan resep rakitan.' });
  }
});

app.delete('/api/workshop/recipes/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    const recipeId = Number(req.params.id);
    const state = await deleteRecipeForUser(req.dbUserId!, recipeId, getSlotId(req));
    res.json(state);
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Gagal menghapus resep rakitan.' });
  }
});

app.post('/api/workshop/recipes/:id/instantiate', requireAuth, async (req: AuthRequest, res) => {
  try {
    const recipeId = Number(req.params.id);
    const state = await instantiateRecipeForUser(
      req.dbUserId!,
      recipeId,
      req.body?.customerLabel,
      getSlotId(req)
    );
    res.json(state);
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Gagal menjalankan resep rakitan.' });
  }
});

app.post('/api/workshop/builds/duplicate', requireAuth, async (req: AuthRequest, res) => {
  try {
    const state = await duplicateBuildBatchForUser(req.dbUserId!, req.body, getSlotId(req));
    res.json(state);
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Gagal menyalin proyek rakitan.' });
  }
});

app.post('/api/workshop/builds/cancel', requireAuth, async (req: AuthRequest, res) => {
  try {
    const needsIds = Array.isArray(req.body?.needsIds) ? req.body.needsIds : [];
    const state = await cancelBuildBatchForUser(req.dbUserId!, needsIds, getSlotId(req));
    res.json(state);
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Gagal membatalkan proyek rakit PC.' });
  }
});

app.post('/api/workshop/charts', requireAuth, async (req: AuthRequest, res) => {
  try {
    const state = await saveChartForUser(req.dbUserId!, req.body, getSlotId(req));
    res.json(state);
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Gagal menyimpan grafik.' });
  }
});

app.post('/api/workshop/charts/reorder', requireAuth, async (req: AuthRequest, res) => {
  try {
    const state = await updateChartOrderOrPinForUser(
      req.dbUserId!,
      req.body.updates || [],
      getSlotId(req)
    );
    res.json(state);
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Gagal memperbarui urutan grafik.' });
  }
});

app.delete('/api/workshop/charts/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    const chartId = Number(req.params.id);
    const state = await deleteChartForUser(req.dbUserId!, chartId, getSlotId(req));
    res.json(state);
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Gagal menghapus grafik.' });
  }
});

app.patch('/api/workshop/settings', requireAuth, async (req: AuthRequest, res) => {
  try {
    const state = await updateSettingsForUser(req.dbUserId!, req.body, getSlotId(req));
    res.json(state);
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Gagal menyimpan pengaturan.' });
  }
});

app.post('/api/workshop/advance-day', requireAuth, async (req: AuthRequest, res) => {
  try {
    const days = Number(req.body?.days ?? 1);
    const state = await advanceDayForUser(
      req.dbUserId!,
      Number.isFinite(days) && days > 0 ? days : 1,
      getSlotId(req)
    );
    res.json(state);
  } catch (err: any) {
    res.status(400).json({ error: err.message || 'Gagal memajukan hari.' });
  }
});

app.post('/api/workshop/cart', requireAuth, async (req: AuthRequest, res) => {
  try {
    const state = await addToCartForUser(req.dbUserId!, req.body, getSlotId(req));
    res.json(state);
  } catch (err: any) {
    res.status(400).json({ error: err.message || 'Gagal menambahkan ke cart.' });
  }
});

app.patch('/api/workshop/cart/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    const cartId = Number(req.params.id);
    const state = await updateCartItemForUser(req.dbUserId!, cartId, req.body, getSlotId(req));
    res.json(state);
  } catch (err: any) {
    res.status(400).json({ error: err.message || 'Gagal memperbarui item cart.' });
  }
});

app.delete('/api/workshop/cart/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    const cartId = Number(req.params.id);
    const state = await removeCartItemForUser(req.dbUserId!, cartId, getSlotId(req));
    res.json(state);
  } catch (err: any) {
    res.status(400).json({ error: err.message || 'Gagal menghapus item cart.' });
  }
});

app.delete('/api/workshop/cart', requireAuth, async (req: AuthRequest, res) => {
  try {
    const state = await clearCartForUser(req.dbUserId!, getSlotId(req));
    res.json(state);
  } catch (err: any) {
    res.status(400).json({ error: err.message || 'Gagal mengosongkan cart.' });
  }
});

app.post('/api/workshop/cart/checkout', requireAuth, async (req: AuthRequest, res) => {
  try {
    const rawChoices = req.body?.deliveryChoices;
    const deliveryChoice =
      rawChoices && typeof rawChoices === 'object'
        ? {
            standard: rawChoices.standard === 'same_day' ? ('same_day' as const) : ('next_day' as const),
            watercool:
              rawChoices.watercool === 'same_day' ? ('same_day' as const) : ('next_day' as const),
            custom_cables:
              rawChoices.custom_cables === 'same_day' ? ('same_day' as const) : ('next_day' as const),
          }
        : req.body?.deliveryType === 'same_day'
          ? ('same_day' as const)
          : ('next_day' as const);
    const overrideDate = typeof req.body?.date === 'string' ? req.body.date : undefined;
    const state = await checkoutCartForUser(
      req.dbUserId!,
      deliveryChoice,
      overrideDate,
      getSlotId(req)
    );
    res.json(state);
  } catch (err: any) {
    res.status(400).json({ error: err.message || 'Gagal melakukan checkout cart.' });
  }
});

app.delete('/api/workshop/deliveries/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    const deliveryId = Number(req.params.id);
    const state = await cancelPendingDeliveryForUser(req.dbUserId!, deliveryId, getSlotId(req));
    res.json(state);
  } catch (err: any) {
    res.status(400).json({ error: err.message || 'Gagal membatalkan pengiriman.' });
  }
});

app.post('/api/workshop/service-categories', requireAuth, async (req: AuthRequest, res) => {
  try {
    const state = await addServiceCategoryForUser(
      req.dbUserId!,
      String(req.body?.name || ''),
      getSlotId(req)
    );
    res.json(state);
  } catch (err: any) {
    res.status(400).json({ error: err.message || 'Gagal menambahkan kategori servis.' });
  }
});

app.delete('/api/workshop/service-categories', requireAuth, async (req: AuthRequest, res) => {
  try {
    const rawName = req.body?.name ?? req.query?.name;
    const state = await deleteServiceCategoryForUser(
      req.dbUserId!,
      String(rawName || ''),
      getSlotId(req)
    );
    res.json(state);
  } catch (err: any) {
    res.status(400).json({ error: err.message || 'Gagal menghapus kategori servis.' });
  }
});

app.post('/api/workshop/service-task-presets', requireAuth, async (req: AuthRequest, res) => {
  try {
    const state = await addServiceTaskPresetForUser(
      req.dbUserId!,
      String(req.body?.label || ''),
      getSlotId(req)
    );
    res.json(state);
  } catch (err: any) {
    res.status(400).json({ error: err.message || 'Gagal menambahkan pilihan checklist.' });
  }
});

app.delete('/api/workshop/service-task-presets', requireAuth, async (req: AuthRequest, res) => {
  try {
    const rawLabel = req.body?.label ?? req.query?.label;
    const state = await deleteServiceTaskPresetForUser(
      req.dbUserId!,
      String(rawLabel || ''),
      getSlotId(req)
    );
    res.json(state);
  } catch (err: any) {
    res.status(400).json({ error: err.message || 'Gagal menghapus pilihan checklist.' });
  }
});

app.post('/api/workshop/orders', requireAuth, async (req: AuthRequest, res) => {
  try {
    const state = await createServiceOrderForUser(req.dbUserId!, req.body, getSlotId(req));
    res.json(state);
  } catch (err: any) {
    res.status(400).json({ error: err.message || 'Gagal menyimpan order pelanggan.' });
  }
});

app.patch('/api/workshop/orders/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    const orderId = Number(req.params.id);
    const state = await updateServiceOrderForUser(
      req.dbUserId!,
      orderId,
      req.body,
      getSlotId(req)
    );
    res.json(state);
  } catch (err: any) {
    res.status(400).json({ error: err.message || 'Gagal memperbarui order pelanggan.' });
  }
});

app.post('/api/workshop/orders/:id/complete', requireAuth, async (req: AuthRequest, res) => {
  try {
    const orderId = Number(req.params.id);
    const state = await completeServiceOrderForUser(
      req.dbUserId!,
      orderId,
      req.body,
      getSlotId(req)
    );
    res.json(state);
  } catch (err: any) {
    res.status(400).json({ error: err.message || 'Gagal menyelesaikan order pelanggan.' });
  }
});

app.delete('/api/workshop/orders/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    const orderId = Number(req.params.id);
    const state = await deleteServiceOrderForUser(req.dbUserId!, orderId, getSlotId(req));
    res.json(state);
  } catch (err: any) {
    res.status(400).json({ error: err.message || 'Gagal menghapus order pelanggan.' });
  }
});

app.post('/api/workshop/notes', requireAuth, async (req: AuthRequest, res) => {
  try {
    const state = await addNoteForUser(req.dbUserId!, req.body, getSlotId(req));
    res.json(state);
  } catch (err: any) {
    res.status(400).json({ error: err.message || 'Gagal menambahkan catatan.' });
  }
});

app.patch('/api/workshop/notes/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    const noteId = Number(req.params.id);
    const state = await updateNoteForUser(req.dbUserId!, noteId, req.body, getSlotId(req));
    res.json(state);
  } catch (err: any) {
    res.status(400).json({ error: err.message || 'Gagal memperbarui catatan.' });
  }
});

app.delete('/api/workshop/notes/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    const noteId = Number(req.params.id);
    const state = await deleteNoteForUser(req.dbUserId!, noteId, getSlotId(req));
    res.json(state);
  } catch (err: any) {
    res.status(400).json({ error: err.message || 'Gagal menghapus catatan.' });
  }
});

async function startServer() {
  const port = Number(process.env.PORT) || 3000;
  const isProd = process.env.NODE_ENV === 'production';

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(port, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${port}`);
  });
}

startServer();
