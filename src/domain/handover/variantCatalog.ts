import type {
  ProductVariant,
  ProductVariantInput,
  UserProfile,
} from '../../shared/types/handover';

export function canManageProductVariants(
  user: Pick<UserProfile, 'role' | 'approvalStatus'> | null | undefined
): boolean {
  if (!user) return false;
  if (user.approvalStatus === 'pending' || user.approvalStatus === 'rejected') {
    return false;
  }
  return user.role === 'admin' || user.role === 'supervisor';
}

export const VARIANT_MID_PATTERN = /^[0-9]{1,32}$/;
export const VARIANT_DESCRIPTION_MAX_LENGTH = 200;

interface RawVariantSeed {
  mid: string;
  description: string;
}

const RAW_PDF_VARIANTS: readonly RawVariantSeed[] = [
  // Page 1 (30)
  { mid: '62849', description: 'Boom Cinta Liq Sct 20Ml Lavender /C' },
  { mid: '1062849', description: 'Boom Cinta Liq Sct 20Ml Lavender 2RX/L' },
  { mid: '62750', description: 'Boom Cinta Liq Pch 510Ml Lavender' },
  { mid: '62751', description: 'Boom Cinta Liq Pch 510Ml Rose' },
  { mid: '62748', description: 'Boom Cinta Liq Pch 565Ml Lavender XF60ML' },
  { mid: '62749', description: 'Boom Cinta Liq Pch 565Ml Rose XF60ML' },
  { mid: '62787', description: 'Boom Cinta Liq Pch 1.6Lt Lavender' },
  { mid: '62788', description: 'Boom Cinta Liq Pch 1.6Lt Rose' },
  { mid: '62984', description: 'Boom Cinta Liq Jrc 4.5Lt Lavender' },
  { mid: '80542', description: 'Soklin Liq Mtc Pch 700Gr Fresh' },
  { mid: '80543', description: 'Soklin Liq Mtc Pch 700Gr Nature' },
  { mid: '80821', description: 'Soklin Liq Mtc Pch 700Gr Flowers' },
  { mid: '80549', description: 'Soklin Liq Mtc Pch 1.45Kg Fresh' },
  { mid: '80550', description: 'Soklin Liq Mtc Pch 1.45Kg Flowers' },
  { mid: '81059', description: 'Soklin Liq Mtc Pch 1.45Kg Midnight' },
  { mid: '17008570', description: 'Sample Ekonomi Pencuci Piring Pch 60ml' },
  { mid: '61529', description: 'Ekonomi Dwl Pch 122Ml Siwak Limau' },
  { mid: '62237', description: 'Ekonomi Dwl Pch 122Ml Sereh' },
  { mid: '1062739', description: 'Ekonomi Dwl Pch 122Ml Nanas /C' },
  { mid: '61170', description: 'Ekonomi Dwl Pch 125Gr Jeruk Nps 2PX1' },
  { mid: '62739', description: 'Ekonomi Dwl Pch 125Gr Nanas 2PX1' },
  { mid: '61172', description: 'Ekonomi Dwl Pch 235Ml Jeruk Nps' },
  { mid: '61530', description: 'Ekonomi Dwl Pch 235Ml Siwak Limau' },
  { mid: '63541', description: 'Ekonomi Dwl Pch 350Gr Jeruk Nps' },
  { mid: '63542', description: 'Ekonomi Dwl Pch 350Gr Nanas' },
  { mid: '63073', description: 'Ekonomi Dwl Btl 650Gr Nat Jrk Np' },
  { mid: '1063073', description: 'Ekonomi Dwl Btl 650Gr Nat Jrk Np Rlc' },
  { mid: '61531', description: 'Ekonomi Dwl Pch 675Gr Siwak Limau' },
  { mid: '62239', description: 'Ekonomi Dwl Pch 675Gr Sereh' },
  { mid: '62740', description: 'Ekonomi Dwl Pch 675Gr Nanas' },

  // Page 2 (30)
  { mid: '1061171', description: 'Ekonomi Dwl Pch 630Gr Jeruk Nps /P' },
  { mid: '61171', description: 'Ekonomi Dwl Pch 675Gr Jeruk Nps' },
  { mid: '1062740', description: 'Ekonomi Dwl Pch 630GR Nanas /P' },
  { mid: '61173', description: 'Ekonomi Dwl Btl 750Ml Jeruk Nps' },
  { mid: '17005736', description: 'Solve Dwl Btl 750Ml Klm 12P' },
  { mid: '17006635', description: 'Dishwashing Liq Solve Lmngrss 12btl750ml' },
  { mid: '17006640', description: 'Solve Dwl Btl 750Ml Klm AO' },
  { mid: '63462', description: 'Ekonomi Dwl Pch 910Gr Nanas' },
  { mid: '61895', description: 'Ekonomi Dwl Pch 1.5Kg Jeruk Nps' },
  { mid: '63244', description: 'Ekonomi Dwl Pch 1.5Kg Nanas' },
  { mid: '62041', description: 'Ekonomi Dwl Jrc 5Lt Jeruk Nps' },
  { mid: '61862', description: 'Soklin Liq Sct 20Gr Korean Camelia' },
  { mid: '63213', description: 'Soklin Liq Sct 20Gr Hijab' },
  { mid: '80361', description: 'Soklin Liq Sct 20Gr Violet' },
  { mid: '80540', description: 'Soklin Liq Sct 20GR Perfume' },
  { mid: '1060896', description: 'Soklin Liq Sct 20GR Anti Bact' },
  { mid: '1060915', description: 'Soklin Liq Sct 20GR Softergent' },
  { mid: '1061224', description: 'Soklin Liq Sct 20GR Sakura' },
  { mid: '1080888', description: 'Soklin Liq Sct 20Gr White & Bright' },
  { mid: '61224', description: 'Soklin Liq Sct 22Gr Sakura 12PX1' },
  { mid: '80888', description: 'Soklin Liq Sct 22Gr White & Bright 12PX1' },
  { mid: '1061862', description: 'Soklin Liq Sct 22Gr Korean Camelia 12PX1' },
  { mid: '1063213', description: 'Soklin Liq Sct 22Gr Hijab 12PX1' },
  { mid: '1080361', description: 'Soklin Liq Sct 22Gr Violet 12PX1' },
  { mid: '1160896', description: 'Soklin Liq Sct 22Gr Anti Bact 12PX1' },
  { mid: '1160915', description: 'Soklin Liq Sct 22Gr Softergent 12PX1' },
  { mid: '1180540', description: 'Soklin Liq Sct 22Gr Perfume 12PX1' },
  { mid: '61223', description: 'Soklin Liq Sct 40Ml Sakura 6PX1' },
  { mid: '61863', description: 'Soklin Liq Sct 40Gr Korean Camelia 6PX1' },
  { mid: '62376', description: 'Soklin Liq Sct 40Gr Lavender 6PX1' },

  // Page 3 (30)
  { mid: '62867', description: 'Soklin Liq Sct 40Ml Rose 6PX1' },
  { mid: '80539', description: 'Soklin Liq Sct 40Gr Perfume 6PX1' },
  { mid: '80887', description: 'Soklin Liq Sct 40Gr White & Bright 6PX1' },
  { mid: '1080362', description: 'Soklin Liq Sct 40Gr Violet 6PX1' },
  { mid: '1160916', description: 'Soklin Liq Sct 40Gr Softergent 6PX1' },
  { mid: '63128', description: 'Soklin Liq Sct 80Gr Rose 3PX1' },
  { mid: '63212', description: 'Soklin Liq Sct 40Gr Hijab 6PX/C' },
  { mid: '80535', description: 'Soklin Liq Pch 665Gr Perfume' },
  { mid: '63129', description: 'Soklin Liq Sct 80Gr Lilac 3PX1' },
  { mid: '63240', description: 'Soklin Liq Sct 80Ml Db Green Tea 3PX1' },
  { mid: '1063240', description: 'Soklin Liq Sct 80Ml Db Green Tea /C' },
  { mid: '60984', description: 'Soklin Liq Pch 100Ml Anti Bact' },
  { mid: '60985', description: 'Soklin Liq Pch 100Ml Softergent' },
  { mid: '60986', description: 'Soklin Liq Pch 100Ml Violet' },
  { mid: '80538', description: 'Soklin Liq Pch 100Ml Perfume' },
  { mid: '60987', description: 'Soklin Liq Pch 210Ml Anti Bact' },
  { mid: '60988', description: 'Soklin Liq Pch 210Ml Softergent' },
  { mid: '60989', description: 'Soklin Liq Pch 230Ml Violet' },
  { mid: '80537', description: 'Soklin Liq Pch 230Ml Perfume' },
  { mid: '61222', description: 'Soklin Liq Pch 400Ml Sakura' },
  { mid: '80363', description: 'Soklin Liq Pch 400Ml Violet' },
  { mid: '80536', description: 'Soklin Liq Pch 400Ml Perfume' },
  { mid: '80886', description: 'Soklin Liq Pch 400Ml White & Bright' },
  { mid: '1060898', description: 'Soklin Liq Pch 400Ml Anti Bact Rlc' },
  { mid: '1060917', description: 'Soklin Liq Pch 400Ml Softergent Rlc' },
  { mid: '62377', description: 'Soklin Liq Pch 500Gr Lavender' },
  { mid: '62432', description: 'Soklin Liq Pch 500Gr White & Bright' },
  { mid: '62433', description: 'Soklin Liq Pch 500Gr Korean Camelia' },
  { mid: '62642', description: 'Soklin Liq Pch 500Gr Sakura' },
  { mid: '62776', description: 'Soklin Liq Btl 700Ml Lilac' },

  // Page 4 (30)
  { mid: '62777', description: 'Soklin Liq Btl 700Ml Rose' },
  { mid: '63241', description: 'Soklin Liq Btl 700Ml Green Tea' },
  { mid: '63522', description: 'Soklin Liq Btl 700Ml Edp Biru' },
  { mid: '63523', description: 'Soklin Liq Btl 700Ml Edp Ungu' },
  { mid: '1063241', description: 'Soklin Liq Btl 700Ml Green Tea Rlc' },
  { mid: '61221', description: 'Soklin Liq Pch 665Gr Sakura' },
  { mid: '63210', description: 'Soklin Liq Pch 665Gr Hijab' },
  { mid: '80364', description: 'Soklin Liq Pch 665Gr Violet' },
  { mid: '1060918', description: 'Soklin Liq Pch 665Gr Softergent' },
  { mid: '63455', description: 'So Soft Liq Pch 1.5Kg Rose&Wtrl' },
  { mid: '9960918', description: 'Soklin Liquid Det Soft Pch 700ml Wip' },
  { mid: '9980364', description: 'Soklin Liquid Det Violet Pch 700ml Wip' },
  { mid: '9980535', description: 'Soklin Liquid Det Perfume Pch 700ml Wip' },
  { mid: '61864', description: 'Soklin Liq Pch 720Ml Korean Camelia' },
  { mid: '1060899', description: 'Soklin Liq Pch 665Gr Anti Bact' },
  { mid: '62378', description: 'Soklin Liq Pch 750Ml Lavender' },
  { mid: '80885', description: 'Soklin Liq Pch 750Ml White & Bright' },
  { mid: '61220', description: 'Soklin Liq Btl 1Lt Sakura' },
  { mid: '61865', description: 'Soklin Liq Btl 1Lt Korean Camelia' },
  { mid: '80365', description: 'Soklin Liq Btl 1Lt Violet' },
  { mid: '80534', description: 'Soklin Liq Btl 1Lt Perfume' },
  { mid: '80884', description: 'Soklin Liq Btl 1Lt White & Bright' },
  { mid: '1060900', description: 'Soklin Liq Btl 1Lt Anti Bact Rlc' },
  { mid: '1060919', description: 'Soklin Liq Btl 1Lt Softergent Rlc' },
  { mid: '17003882', description: 'Liqdet Soklin Softergent Exp Bottle 1l' },
  { mid: '17003914', description: 'Liqdet Soklin Antibact Bottle Exp 1000ml' },
  { mid: '17004349', description: 'Liqdet Soklin Violet Bottle 6pcs 1lt' },
  { mid: '17004350', description: 'Liqdet Soklin Perfume Bottle 6pcs 1lt' },
  { mid: '17005005', description: 'Liqdet Soklin Sakura Bottle 6pcs 1lt' },
  { mid: '17005006', description: 'Liqdet Soklin Whitebright Bottle 6pcs1lt' },

  // Page 5 (30)
  { mid: '17005670', description: 'Soklin Liq Btl 1Lt Anti Bac' },
  { mid: '17005671', description: 'Soklin Liq Btl 1Lt Intnse Prfme' },
  { mid: '62379', description: 'Soklin Liq Pch 1.45Kg Lavender' },
  { mid: '62864', description: 'Soklin Liq Pch 1.45Kg Lilac' },
  { mid: '62866', description: 'Soklin Liq Pch 1.45Kg Rose' },
  { mid: '63547', description: 'Soklin Liq Pch 1.45Kg Green Tea' },
  { mid: '63249', description: 'Soklin Liq Pch 1.45Kg Hijab' },
  { mid: '61411', description: 'Soklin Liq Pch 1.45Kg Perfume' },
  { mid: '62140', description: 'Soklin Liq Pch 1.45Kg Sakura' },
  { mid: '80810', description: 'Soklin Liq Pch 1.45Kg Softergent' },
  { mid: '80811', description: 'Soklin Liq Pch 1.45Kg Violet' },
  { mid: '1060924', description: 'Soklin Liq Bib 20Lt Anti Bact' },
  { mid: '62625', description: 'So Soft Liq Sct 80Gr Db Rose&Wtrl 3PX1' },
  { mid: '62626', description: 'So Soft Liq Sct 80Gr Db Sakura 3PX1' },
  { mid: '62811', description: 'So Soft Liq Sct 80Gr Db Peony 3PX1' },
  { mid: '1062625', description: 'So Soft Liq Sct 80Ml Db Nature /C' },
  { mid: '1062626', description: 'So Soft Liq Sct 80Ml Db Sakura /C' },
  { mid: '1062811', description: 'So Soft Liq Sct 80Ml Db Peony /C' },
  { mid: '1162625', description: 'So Soft Liq Sct 80Ml Db Nature /P9IN' },
  { mid: '1162626', description: 'So Soft Liq Sct 80Ml Db Sakura /P9IN' },
  { mid: '1162811', description: 'So Soft Liq Sct 80Ml Db Peony /P9IN' },
  { mid: '1163204', description: 'So Soft Liq Sct 80Ml Db Floral /P9IN' },
  { mid: '1262625', description: 'So Soft Liq Sct 80Ml Db Rose&Wtrl 6PX1' },
  { mid: '1262626', description: 'So Soft Liq Sct 80Ml Db Sakura 6PX1' },
  { mid: '1262811', description: 'So Soft Liq Sct 80Ml Db Peony 6PX1' },
  { mid: '1362625', description: 'So Soft Liq Sct 80Ml Db Nature /P7.5I' },
  { mid: '1362626', description: 'So Soft Liq Sct 80Ml Db Sakura /P7.5I' },
  { mid: '1362811', description: 'So Soft Liq Sct 80Ml Db Peony /P7.5I' },
  { mid: '1363204', description: 'So Soft Liq Sct 80Ml Db Floral /P7.5I' },
  { mid: '1462625', description: 'So Soft Liq Sct 80Ml Db Nature /P7.5' },

  // Page 6 (30)
  { mid: '1462626', description: 'So Soft Liq Sct 80Ml Db Sakura /P7.5' },
  { mid: '1462811', description: 'So Soft Liq Sct 80Gr Db Peony /P6' },
  { mid: '1463204', description: 'So Soft Liq Sct 80Gr Db Floral /P6' },
  { mid: '62654', description: 'So Soft Liq Pch 360Ml Rose&Wtrl' },
  { mid: '62655', description: 'So Soft Liq Pch 360Ml Sakura' },
  { mid: '62656', description: 'So Soft Liq Pch 360Ml Freesia' },
  { mid: '62260', description: 'So Soft Liq Btl 700Gr Rose&Wtrl' },
  { mid: '62293', description: 'So Soft Liq Btl 700Gr Sakura' },
  { mid: '62295', description: 'So Soft Liq Btl 700Gr Freesia' },
  { mid: '62809', description: 'So Soft Liq Btl 700Gr Peony' },
  { mid: '63203', description: 'So Soft Liq Btl 700Gr Floral' },
  { mid: '1062260', description: 'So Soft Liq Btl 700Ml Rose&Wtrl Pop /P' },
  { mid: '1062293', description: 'So Soft Liq Btl 700Ml Sakura Pop /P' },
  { mid: '1062295', description: 'So Soft Liq Btl 700Ml Freesia Pop /P' },
  { mid: '1062809', description: 'So Soft Liq Btl 700Ml Peony /P' },
  { mid: '62292', description: 'So Soft Liq Pch 700Gr Rose&Wtrl' },
  { mid: '1160897', description: 'Soklin Liq Sct 40Gr Anti Bact 6PX1' },
  { mid: '63456', description: 'So Soft Liq Pch 1.5Kg Peony' },
  { mid: '63457', description: 'So Soft Liq Pch 1.5Kg Sakura' },
  { mid: '17005203', description: 'Soklin Liq Sct 30Ml Intnse Prfme 144P' },
  { mid: '17005205', description: 'Soklin Liq Sct 30Ml Ultra Clean 144P' },
  { mid: '17005630', description: 'Soklin Liq Sct 30Ml Ultra Clean WAF' },
  { mid: '17005631', description: 'Soklin Liq Sct 30Ml Intnse Prfme WAF' },
  { mid: '17008929', description: 'Soklin Liq Sct 30Ml Intnse Prfme 156P WA' },
  { mid: '17008930', description: 'Soklin Liq Sct 30Ml Ultra Clean 156P WAF' },
  { mid: '17009412', description: 'Soklin Liq Sct 30Ml Intnse Prfme' },
  { mid: '17009413', description: 'Soklin Liq Sct 30Ml Ultra Clean' },
  { mid: '17009486', description: 'Soklin Liq Pch 450Ml Smart Ult Cln GH' },
  { mid: '17009488', description: 'Soklin Liq Pch 450Ml Smart Int Pfm GH' },
  { mid: '17005202', description: 'Soklin Liq Btl 1.1Lt Intnse Prfme' },

  // Page 7 (30)
  { mid: '17005204', description: 'Soklin Liq Btl 1.1Lt Ultra Clean' },
  { mid: '17005628', description: 'Soklin Liq Btl 1.1Lt Intnse Prfme WAF' },
  { mid: '17005629', description: 'Soklin Liq Btl 1.1Lt Ultra Clean WAF' },
  { mid: '17007192', description: 'Wings Liq Sct 40Ml Floral Bqt PH' },
  { mid: '17007193', description: 'Wings Liq Sct 40Ml Nature Fresh PH' },
  { mid: '17008499', description: 'Wings Liq Sct 50Ml Floral Bqt' },
  { mid: '17008500', description: 'Wings Liq Sct 50Ml Nature Fresh' },
  { mid: '17009404', description: 'Wings Liq Sct 50Ml Floral Bqt 5PX1' },
  { mid: '17009405', description: 'Wings Liq Sct 50Ml Nature Fresh 5PX1' },
  { mid: '17009530', description: 'Wings Liq Sct 50Ml Nature 5PX1 B6 PH' },
  { mid: '17009531', description: 'Wings Liq Sct 50Ml Floral Bqt 5PX1 B6 PH' },
  { mid: '17007194', description: 'Wings Liq Btl 700Ml Floral Bqt PH' },
  { mid: '17007195', description: 'Wings Liq Btl 700Ml Nature Fresh PH' },
  { mid: '17009402', description: 'Wings Liq Btl 700Ml Floral Bqt' },
  { mid: '17009403', description: 'Wings Liq Btl 700Ml Nature Fresh' },
  { mid: '17009365', description: 'Wings Liq Pch 900Ml Nature Fresh' },
  { mid: '17009462', description: 'Wings Liq Pch 900Ml Floral Bqt PH' },
  { mid: '13002582', description: 'IGO Ekonomi Dwl 125Gr Jeruk Nps Liq Wip' },
  { mid: '1361170', description: 'Ekonomi Dwl Pch 125Gr Jeruk Nipis 3PG1' },
  { mid: '1262739', description: 'Ekonomi Dwl Pch 125Gr Nanas 3PG1' },
  { mid: '13003160', description: 'IGO Soklin Liq Skr Blssm Liq Wip Mim' },
  { mid: '13003158', description: 'IGO Soklin Liq Anti Bact Liq Wip Mim' },
  { mid: '13003159', description: 'IGO Soklin Liq Violet Liq Wip Mim' },
  { mid: '13003161', description: 'IGO Soklin Liq Hjb Cool Liq Wip Mim' },
  { mid: '17009611', description: 'Soklin Liq Sct 40Ml Intnse Prfme GH' },
  { mid: '17009612', description: 'Soklin Liq Sct 40Ml Ultra Clean' },
  { mid: '17009485', description: 'Soklin Liq Pch 1Lt Smart Int Pfm GH' },
  { mid: '17009487', description: 'Soklin Liq Pch 1Lt Smart Ult Cln GH' },
  { mid: '1563204', description: 'So Soft Liq Sct 80Gr Floral Lily' },
  { mid: '1461170', description: 'Ekonomi Dwl Pch 125Gr Jeruk Nipis' },

  // Page 8 (14)
  { mid: '1362739', description: 'Ekonomi Dwl Pch 125Gr Nanas&Nipis' },
  { mid: '13003385', description: 'WIP Soklin Liq Btl 650gr Eng Rs Liq Mim' },
  { mid: '13003386', description: 'WIP Soklin Liq Btl 650gr Grn Tea Liq Mim' },
  { mid: '13003387', description: 'WIP Soklin Liq Btl 650gr Lilac Liq Mim' },
  { mid: '13003389', description: 'WIP Soklin Liq Btl 650gr Ungu Liq Mim' },
  { mid: '13003388', description: 'WIP Soklin Liq Btl 650gr Biru Liq Mim' },
  { mid: '1061531', description: 'Ekonomi Dwl Pch 630Gr Siwak & Jn (POP)' },
  { mid: '1062239', description: 'Ekonomi Dwl Pch 630Gr Sereh & Jn POP' },
  { mid: '62765', description: 'So Fresh Btl 10Ml Eucalyptus 1PX1' },
  { mid: '62766', description: 'So Fresh Btl 10Ml Hot 1PX1' },
  { mid: '62767', description: 'So Fresh Btl 10Ml Citrus 1PX1' },
  { mid: '63686', description: 'So Fresh Btl 10Ml Lavender 1PX1' },
  { mid: '50126', description: 'Nuvo Wipes Bag 50Sht Merah 1PX1' },
  { mid: '50127', description: 'Nuvo Wipes Bag 50Sht Biru 1PX1' },
];

export const DEFAULT_PRODUCT_VARIANTS: readonly ProductVariant[] =
  RAW_PDF_VARIANTS.map((item) => ({
    id: `mid_${item.mid}`,
    mid: item.mid,
    description: item.description,
    source: 'default' as const,
  }));

export function normalizeVariantMid(raw: string): string {
  return raw.trim();
}

export function normalizeVariantDescription(raw: string): string {
  return raw.trim().replace(/\s+/g, ' ').slice(0, VARIANT_DESCRIPTION_MAX_LENGTH);
}

export function validateProductVariantInput(input: ProductVariantInput): {
  valid: boolean;
  mid: string;
  description: string;
  errors: Partial<Record<keyof ProductVariantInput, string>>;
} {
  const mid = normalizeVariantMid(input.mid ?? '');
  const description = normalizeVariantDescription(input.description ?? '');
  const errors: Partial<Record<keyof ProductVariantInput, string>> = {};

  if (!mid) {
    errors.mid = 'MID wajib diisi (angka).';
  } else if (!VARIANT_MID_PATTERN.test(mid)) {
    errors.mid = 'MID hanya boleh berisi angka (1-32 digit).';
  }

  if (!description) {
    errors.description = 'Deskripsi varian wajib diisi.';
  } else if (description.length > VARIANT_DESCRIPTION_MAX_LENGTH) {
    errors.description = `Deskripsi varian maksimal ${VARIANT_DESCRIPTION_MAX_LENGTH} karakter.`;
  }

  return {
    valid: Object.keys(errors).length === 0,
    mid,
    description,
    errors,
  };
}

export function mergeProductVariants(
  firestoreVariants: ProductVariant[],
  defaults: readonly ProductVariant[] = DEFAULT_PRODUCT_VARIANTS
): ProductVariant[] {
  const byMid = new Map<string, ProductVariant>();
  const orderedKeys: string[] = [];

  // 1. Firebase variants terlebih dahulu agar penambahan admin muncul di daftar teratas & override default jika MID sama
  for (const item of firestoreVariants) {
    const mid = normalizeVariantMid(item.mid);
    const description = normalizeVariantDescription(item.description);
    if (!mid || !description) continue;
    const key = mid;
    if (!byMid.has(key)) {
      orderedKeys.push(key);
    }
    byMid.set(key, {
      ...item,
      mid,
      description,
      source: 'firebase',
    });
  }

  // 2. Bawaan katalog PDF (fallback langsung tersedia tanpa tunggu seed manual)
  for (const item of defaults) {
    const mid = normalizeVariantMid(item.mid);
    const description = normalizeVariantDescription(item.description);
    if (!mid || !description) continue;
    if (!byMid.has(mid)) {
      orderedKeys.push(mid);
      byMid.set(mid, {
        ...item,
        mid,
        description,
        source: 'default',
      });
    }
  }

  return orderedKeys
    .map((key) => byMid.get(key))
    .filter((item): item is ProductVariant => Boolean(item));
}

export function planInitialVariantSeedBatch(
  existingVariants: readonly ProductVariant[],
  defaults: readonly ProductVariant[] = DEFAULT_PRODUCT_VARIANTS
): { mid: string; description: string }[] {
  const existingMids = new Set(
    existingVariants
      .map((item) => normalizeVariantMid(item.mid))
      .filter(Boolean)
  );
  const seen = new Set<string>();
  const batch: { mid: string; description: string }[] = [];

  for (const item of defaults) {
    const mid = normalizeVariantMid(item.mid);
    const description = normalizeVariantDescription(item.description);
    if (!mid || !description) continue;
    if (!VARIANT_MID_PATTERN.test(mid)) continue;
    if (existingMids.has(mid) || seen.has(mid)) continue;
    seen.add(mid);
    batch.push({ mid, description });
  }

  return batch;
}

export function searchProductVariants(
  catalog: readonly ProductVariant[],
  rawQuery: string,
  limitCount = 40
): ProductVariant[] {
  const trimmed = rawQuery.trim().toLowerCase();
  if (!trimmed) {
    return catalog.slice(0, limitCount);
  }

  const tokens = trimmed.split(/\s+/).filter(Boolean);
  const scored: { item: ProductVariant; score: number }[] = [];

  for (let i = 0; i < catalog.length; i += 1) {
    const item = catalog[i];
    const midLower = item.mid.toLowerCase();
    const descLower = item.description.toLowerCase();
    const combined = `${midLower} ${descLower}`;

    let allTokensMatch = true;
    for (const token of tokens) {
      if (!combined.includes(token)) {
        allTokensMatch = false;
        break;
      }
    }
    if (!allTokensMatch) continue;

    let score = 0;
    if (midLower === trimmed) {
      score = 1000;
    } else if (midLower.startsWith(trimmed)) {
      score = 800;
    } else if (descLower === trimmed) {
      score = 750;
    } else if (descLower.startsWith(trimmed)) {
      score = 650;
    } else if (midLower.includes(trimmed)) {
      score = 500;
    } else if (descLower.includes(trimmed)) {
      score = 350;
    } else {
      score = 200;
    }

    if (item.source === 'firebase') {
      score += 10;
    }

    scored.push({ item, score });
  }

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return a.item.description.localeCompare(b.item.description, undefined, {
      numeric: true,
      sensitivity: 'base',
    });
  });

  return scored.slice(0, limitCount).map((entry) => entry.item);
}
