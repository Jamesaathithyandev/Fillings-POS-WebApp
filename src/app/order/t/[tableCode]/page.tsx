import QrOrderClient from '@/components/QrOrderClient';
import { loadPublicQrCatalog } from '@/lib/qrCatalogServer';
import { resolvePublicPreviewOrigin } from '@/lib/qrPreviewOrigin';

export const dynamic = 'force-dynamic';

export default async function TableOrderPage({
  params,
  searchParams,
}: {
  params: Promise<{ tableCode: string }>;
  searchParams: Promise<{ previewAsOf?: string; adminPreview?: string }>;
}) {
  const [{ tableCode }, sp] = await Promise.all([params, searchParams]);
  const decodedTable = decodeURIComponent(tableCode);
  const [previewOrigin, initialCatalog] = await Promise.all([
    resolvePublicPreviewOrigin(),
    loadPublicQrCatalog(sp?.previewAsOf ?? null, { entryType: 'table', code: decodedTable }),
  ]);
  return (
    <QrOrderClient
      entryType="table"
      initialTableCode={decodedTable}
      initialCampaignCode={null}
      previewOrigin={previewOrigin}
      initialCatalog={initialCatalog}
      isAdminPreview={sp?.adminPreview === '1'}
    />
  );
}
