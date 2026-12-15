import test from 'node:test';
import assert from 'node:assert/strict';
import {
  canManageProductVariants,
  DEFAULT_PRODUCT_VARIANTS,
  mergeProductVariants,
  planInitialVariantSeedBatch,
  searchProductVariants,
  validateProductVariantInput,
} from './variantCatalog';

test('DEFAULT_PRODUCT_VARIANTS memuat lengkap 224 data MID & Deskripsi unik dari PDF', () => {
  assert.equal(DEFAULT_PRODUCT_VARIANTS.length, 224);
  const midSet = new Set(DEFAULT_PRODUCT_VARIANTS.map((v) => v.mid));
  assert.equal(midSet.size, 224, 'Setiap MID pada katalog PDF harus unik');
  for (const item of DEFAULT_PRODUCT_VARIANTS) {
    assert.match(item.mid, /^[0-9]{1,32}$/);
    assert.ok(item.description.trim().length > 0);
  }
  assert.equal(DEFAULT_PRODUCT_VARIANTS[0]?.mid, '62849');
  assert.equal(
    DEFAULT_PRODUCT_VARIANTS[0]?.description,
    'Boom Cinta Liq Sct 20Ml Lavender /C'
  );
  assert.equal(DEFAULT_PRODUCT_VARIANTS[223]?.mid, '50127');
  assert.equal(
    DEFAULT_PRODUCT_VARIANTS[223]?.description,
    'Nuvo Wipes Bag 50Sht Biru 1PX1'
  );
});

test('searchProductVariants mencari baik berdasarkan angka MID maupun teks Deskripsi', () => {
  const byMid = searchProductVariants(DEFAULT_PRODUCT_VARIANTS, '62849');
  assert.equal(byMid[0]?.mid, '62849');
  assert.equal(byMid[0]?.description, 'Boom Cinta Liq Sct 20Ml Lavender /C');

  const byTokens = searchProductVariants(DEFAULT_PRODUCT_VARIANTS, 'ekonomi nanas');
  assert.ok(byTokens.length > 0);
  assert.ok(
    byTokens.every(
      (item) =>
        item.description.toLowerCase().includes('ekonomi') &&
        item.description.toLowerCase().includes('nanas')
    )
  );

  const byInitialFocus = searchProductVariants(DEFAULT_PRODUCT_VARIANTS, '', 15);
  assert.equal(byInitialFocus.length, 15);
});

test('mergeProductVariants menggabungkan data Firebase di posisi teratas dan meng-override MID yang sama', () => {
  const merged = mergeProductVariants([
    {
      id: 'mid_999999',
      mid: '999999',
      description: 'Varian Baru Khusus Uji',
    },
    {
      id: 'mid_62849',
      mid: '62849',
      description: 'Boom Cinta Liq Sct 20Ml Lavender /C Revisi',
    },
  ]);

  assert.equal(merged.length, 225);
  assert.equal(merged[0]?.mid, '999999');
  const updated = merged.find((v) => v.mid === '62849');
  assert.equal(updated?.description, 'Boom Cinta Liq Sct 20Ml Lavender /C Revisi');
  assert.equal(updated?.source, 'firebase');
});

test('validateProductVariantInput mewajibkan MID angka dan Deskripsi non-kosong', () => {
  const badMid = validateProductVariantInput({ mid: 'ABC12', description: 'Test' });
  assert.equal(badMid.valid, false);
  assert.ok(badMid.errors.mid);

  const emptyDesc = validateProductVariantInput({ mid: '12345', description: '   ' });
  assert.equal(emptyDesc.valid, false);
  assert.ok(emptyDesc.errors.description);

  const ok = validateProductVariantInput({
    mid: ' 17009999 ',
    description: '  Soklin   Liq Test 500Ml  ',
  });
  assert.equal(ok.valid, true);
  assert.equal(ok.mid, '17009999');
  assert.equal(ok.description, 'Soklin Liq Test 500Ml');
});

test('planInitialVariantSeedBatch menyiapkan seluruh 224 MID saat Master Data kosong dan melewati MID yang sudah ada', () => {
  const fullBatch = planInitialVariantSeedBatch([]);
  assert.equal(fullBatch.length, 224);
  assert.equal(fullBatch[0]?.mid, '62849');

  const partialBatch = planInitialVariantSeedBatch([
    { id: '62849', mid: '62849', description: 'Existing' },
    { id: '50127', mid: '50127', description: 'Existing 2' },
  ]);
  assert.equal(partialBatch.length, 222);
  assert.equal(partialBatch.some((item) => item.mid === '62849'), false);
  assert.equal(partialBatch.some((item) => item.mid === '50127'), false);

  const completeBatch = planInitialVariantSeedBatch(DEFAULT_PRODUCT_VARIANTS);
  assert.equal(completeBatch.length, 0);
});

test('canManageProductVariants mengizinkan Admin dan Supervisor yang disetujui serta menolak Pengawas/pending', () => {
  assert.equal(canManageProductVariants(null), false);
  assert.equal(
    canManageProductVariants({ role: 'admin', approvalStatus: 'approved' }),
    true
  );
  assert.equal(
    canManageProductVariants({ role: 'supervisor', approvalStatus: 'approved' }),
    true
  );
  assert.equal(
    canManageProductVariants({ role: 'pengawas', approvalStatus: 'approved' }),
    false
  );
  assert.equal(
    canManageProductVariants({ role: 'supervisor', approvalStatus: 'pending' }),
    false
  );
  assert.equal(
    canManageProductVariants({ role: 'supervisor', approvalStatus: 'rejected' }),
    false
  );
});
