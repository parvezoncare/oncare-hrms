"use client";

import type { ReactNode } from "react";
import { ChevronLeft, ChevronRight, Inbox } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/card";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { cn } from "@/lib/utils";
import { EmptyState } from "./page";

export interface Column<T> {
  key: string;
  header: string;
  cell: (row: T) => ReactNode;
  className?: string;
  /** Hide below the `md` breakpoint to keep tables readable on phones. */
  hideOnMobile?: boolean;
}

export function DataTable<T extends { id: string }>({
  columns,
  rows,
  loading,
  empty,
  page,
  pageSize,
  total,
  onPageChange,
  onRowClick,
}: {
  columns: Column<T>[];
  rows: T[] | undefined;
  loading?: boolean;
  empty: ReactNode;
  page?: number;
  pageSize?: number;
  total?: number;
  onPageChange?: (p: number) => void;
  onRowClick?: (row: T) => void;
}) {
  const showPager = page !== undefined && pageSize !== undefined && total !== undefined && onPageChange;
  const pages = showPager ? Math.max(1, Math.ceil(total / pageSize)) : 1;
  return (
    <div>
      {loading ? (
        <div className="space-y-3 p-5" aria-busy="true" aria-label="Loading">
          {Array.from({ length: 5 }).map((_, i) => (
            <Skeleton key={i} className="h-9 w-full" />
          ))}
        </div>
      ) : rows && rows.length > 0 ? (
        <Table>
          <THead>
            <tr>
              {columns.map((c) => (
                <TH key={c.key} className={cn(c.hideOnMobile && "hidden md:table-cell", c.className)}>
                  {c.header}
                </TH>
              ))}
            </tr>
          </THead>
          <TBody>
            {rows.map((row) => (
              <TR key={row.id} className={onRowClick ? "cursor-pointer" : undefined} onClick={onRowClick ? () => onRowClick(row) : undefined}>
                {columns.map((c) => (
                  <TD key={c.key} className={cn(c.hideOnMobile && "hidden md:table-cell", c.className)}>
                    {c.cell(row)}
                  </TD>
                ))}
              </TR>
            ))}
          </TBody>
        </Table>
      ) : (
        empty
      )}
      {showPager && total > 0 && (
        <div className="flex items-center justify-between border-t border-border px-4 py-3 text-[13px] text-muted">
          <span>
            {(page - 1) * pageSize + 1}–{Math.min(page * pageSize, total)} of {total}
          </span>
          <div className="flex items-center gap-1">
            <Button variant="secondary" size="icon" className="size-8" disabled={page <= 1} onClick={() => onPageChange(page - 1)} aria-label="Previous page">
              <ChevronLeft />
            </Button>
            <span className="px-2">
              Page {page} of {pages}
            </span>
            <Button variant="secondary" size="icon" className="size-8" disabled={page >= pages} onClick={() => onPageChange(page + 1)} aria-label="Next page">
              <ChevronRight />
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

export const DefaultEmpty = ({ title, description, action }: { title: string; description?: string; action?: ReactNode }) => (
  <EmptyState icon={Inbox} title={title} description={description} action={action} />
);
