"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import type { AssetDto } from "@peopleos/shared-types";
import { AssetDialog } from "@/components/assets/asset-dialog";
import { CATEGORY, CONDITION, STATUS } from "@/components/assets/asset-meta";
import { DataTable, DefaultEmpty, type Column } from "@/components/common/data-table";
import { ErrorState, PageHeader } from "@/components/common/page";
import { Button } from "@/components/ui/button";
import { Badge, Card } from "@/components/ui/card";
import { Input, Select } from "@/components/ui/form-controls";
import { api, errorMessage } from "@/lib/api";
import { useAuth } from "@/lib/auth";

const PAGE_SIZE = 20;

export default function AssetRegisterPage() {
  const { can } = useAuth();
  const router = useRouter();
  const [status, setStatus] = useState("");
  const [category, setCategory] = useState("");
  const [search, setSearch] = useState("");
  const [pageNo, setPageNo] = useState(1);
  const [adding, setAdding] = useState(false);
  const params = { status: status || undefined, category: category || undefined, search: search || undefined, page: pageNo, pageSize: PAGE_SIZE };
  const enabled = can("asset:manage");
  const q = useQuery({ queryKey: ["assets", "list", params], queryFn: () => api.assets.list(params), placeholderData: (p) => p, enabled });
  const sum = useQuery({ queryKey: ["assets", "summary"], queryFn: () => api.assets.summary(), enabled });
  if (!enabled) return <PageHeader title="Asset register" description="You do not have permission to manage assets." />;

  const columns: Column<AssetDto>[] = [
    {
      key: "asset",
      header: "Asset",
      cell: (a) => (
        <div>
          <div className="font-medium">{a.name}</div>
          <div className="text-xs text-subtle">{[a.assetTag, a.serialNumber].filter(Boolean).join(" · ")}</div>
        </div>
      ),
    },
    { key: "cat", header: "Category", hideOnMobile: true, cell: (a) => CATEGORY[a.category] },
    { key: "status", header: "Status", cell: (a) => <Badge tone={STATUS[a.status].tone}>{STATUS[a.status].label}</Badge> },
    { key: "holder", header: "With", cell: (a) => (a.holder ? `${a.holder.name} (${a.holder.employeeCode})` : <span className="text-subtle">—</span>) },
    { key: "cond", header: "Condition", hideOnMobile: true, cell: (a) => CONDITION[a.condition] },
    { key: "centre", header: "Centre", hideOnMobile: true, cell: (a) => a.centre?.name ?? "—" },
  ];

  return (
    <>
      <PageHeader
        title="Asset register"
        description="Laptops, phones, ID cards, uniforms and everything else the organisation gives to people."
        actions={
          <Button onClick={() => setAdding(true)}>
            <Plus /> Add asset
          </Button>
        }
      />
      {sum.data && (
        <section aria-label="Totals" className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
          {([["In all", sum.data.total], ["Available", sum.data.byStatus.AVAILABLE], ["In use", sum.data.byStatus.ASSIGNED], ["In repair", sum.data.byStatus.IN_REPAIR]] as [string, number][]).map(([label, n]) => (
            <Card key={label} className="p-4">
              <p className="text-[13px] font-medium text-muted">{label}</p>
              <p className="mt-1 text-2xl font-semibold tabular-nums">{n}</p>
            </Card>
          ))}
        </section>
      )}
      <Card>
        <div className="flex flex-wrap items-center gap-3 border-b border-border p-4">
          <Input
            aria-label="Search assets"
            placeholder="Name, tag or serial number"
            className="max-w-64"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPageNo(1);
            }}
          />
          <Select
            aria-label="Status"
            className="max-w-40"
            value={status}
            onChange={(e) => {
              setStatus(e.target.value);
              setPageNo(1);
            }}
          >
            <option value="">Every status</option>
            {Object.entries(STATUS).map(([k, v]) => (
              <option key={k} value={k}>
                {v.label}
              </option>
            ))}
          </Select>
          <Select
            aria-label="Category"
            className="max-w-44"
            value={category}
            onChange={(e) => {
              setCategory(e.target.value);
              setPageNo(1);
            }}
          >
            <option value="">Every category</option>
            {Object.entries(CATEGORY).map(([k, label]) => (
              <option key={k} value={k}>
                {label}
              </option>
            ))}
          </Select>
        </div>
        {q.isError ? (
          <div className="p-4">
            <ErrorState message={errorMessage(q.error)} onRetry={() => void q.refetch()} />
          </div>
        ) : (
          <DataTable columns={columns} rows={q.data?.items} loading={q.isLoading} page={pageNo} pageSize={PAGE_SIZE} total={q.data?.total} onPageChange={setPageNo} onRowClick={(a) => router.push(`/assets/${a.id}`)} empty={<DefaultEmpty title="No assets found" description="Add the first asset to start the register." />} />
        )}
      </Card>
      {adding && <AssetDialog asset={null} onClose={() => setAdding(false)} onSaved={(a) => router.push(`/assets/${a.id}`)} />}
    </>
  );
}
