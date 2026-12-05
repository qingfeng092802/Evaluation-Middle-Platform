'use client';

import * as React from 'react';
import {
  createSortedRowModel,
  flexRender,
  rowSortingFeature,
  sortFn_alphanumeric,
  sortFn_basic,
  sortFn_datetime,
  sortFn_text,
  tableFeatures,
  useTable,
  type ColumnDef,
  type RowData,
  type SortingState,
} from '@tanstack/react-table';
import { ArrowDown, ArrowUp, ArrowUpDown } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Table, TableBody, TableCell, TableHead, TableHeaderCell, TableRow } from './table';
import { TableSkeleton } from './skeleton';
import { EmptyState, type EmptyStateKey } from '@/components/shell/empty-state';

/**
 * 表格列定义。
 *
 * `numeric` 一列的意义：数字列**必须**右对齐 + `.num`（`DESIGN.md` §3.2 / §3.3）。
 * 让调用方逐个 `className="text-right num"` 记着写，迟早会漏；声明成列属性后
 * DataTable 统一施加，漏不掉。
 */
export interface DataTableColumn<T> {
  readonly id: string;
  readonly header: string;
  readonly cell: (row: T) => React.ReactNode;
  /** 数字列：右对齐 + `.num` + 固定宽度防抖动。 */
  readonly numeric?: boolean;
  /** 供屏幕阅读器与排序按钮用的额外说明。 */
  readonly srOnlyHeader?: string;
  readonly headerClassName?: string;
  readonly cellClassName?: string;
  /**
   * 可排序列的**取值函数**。
   *
   * 单独给而不是让 TanStack 猜：`cell` 返回的是 JSX，无法参与比较。
   * 缺省时该列不可排序 —— 「能点但点了没反应」比「不能点」更糟。
   */
  readonly sortValue?: (row: T) => string | number | null;
}

interface DataTableProps<T> {
  readonly columns: readonly DataTableColumn<T>[];
  readonly rows: readonly T[];
  readonly getRowId: (row: T) => string;
  /** 加载中：渲染与真实列宽一致的骨架，**不**用 spinner（`DESIGN.md` §6.1）。 */
  readonly loading?: boolean;
  /** refetch 中：保留上一帧、降透明度，不闪骨架。 */
  readonly refreshing?: boolean;
  readonly emptyKey?: EmptyStateKey;
  readonly onRowClick?: (row: T) => void;
  readonly rowAriaLabel?: (row: T) => string;
  readonly className?: string;
}

const DATA_TABLE_FEATURES = tableFeatures({
  rowSortingFeature,
  sortedRowModel: createSortedRowModel(),
  sortFns: {
    alphanumeric: sortFn_alphanumeric,
    datetime: sortFn_datetime,
    text: sortFn_text,
    basic: sortFn_basic,
  },
  columnMeta: {} as { numeric?: boolean },
});

/**
 * 数据表（TanStack Table `^9`，渲染真实 `<table>`）。
 *
 * 三态齐备（`AS-3`）：
 *  - `loading` ⇒ `TableSkeleton`（形状与真实行一致）；
 *  - `rows` 为空 ⇒ `EmptyState`（文案取自 `pages-and-flows.md` §5 原文）；
 *  - `refreshing` ⇒ 保留上一帧 + `opacity-60`，避免骨架闪烁。
 */
export function DataTable<T>({
  columns,
  rows,
  getRowId,
  loading = false,
  refreshing = false,
  emptyKey,
  onRowClick,
  rowAriaLabel,
  className,
}: DataTableProps<T>): React.ReactElement {
  const [sorting, setSorting] = React.useState<SortingState>([]);

  // TanStack v9 要求行数据满足 RowData 约束；内部用 `T & RowData` 兼容外部 `interface` 行类型。
  type TableRowData = T & RowData;

  const columnDefs = React.useMemo<ColumnDef<typeof DATA_TABLE_FEATURES, TableRowData>[]>(
    () =>
      columns.map((c) => ({
        id: c.id,
        header: c.header,
        // 有 sortValue 才排序；`null`/`undefined` 排在最后（与接口的 NULLS LAST 口径一致）
        accessorFn:
          c.sortValue === undefined ? () => undefined : (row: TableRowData) => c.sortValue?.(row) ?? undefined,
        enableSorting: c.sortValue !== undefined,
        sortUndefined: 'last',
        meta: { numeric: c.numeric === true },
        cell: ({ row }) => c.cell(row.original),
      })),
    [columns],
  );

  const table = useTable({
    features: DATA_TABLE_FEATURES,
    data: rows as readonly TableRowData[],
    columns: columnDefs,
    state: { sorting },
    onSortingChange: setSorting,
    getRowId: (row) => getRowId(row),
  });

  if (loading) return <TableSkeleton cols={columns.length} rows={5} />;

  if (rows.length === 0 && emptyKey !== undefined) {
    return <EmptyState stateKey={emptyKey} />;
  }

  return (
    // T-5 根因修复（2026-11-15，两步缺一不可）：
    //  1. `max-w-full`：钉死容器宽度，表格 min-content 溢出交还 overflow-x-auto 内部滚动；
    //  2. `relative`：容器是 8 个 `position:absolute` 的 sr-only span（排序朗读文案等）
    //     的**唯一合法包含块**——没有它，这些 span 的包含块是初始包含块（根），
    //     静态位置落在宽表格右端视口之外（1024 下实测 x=1336），把文档撑宽 313px
    //     且穿透 overflow:hidden/clip 三层裁剪。相对锚定后 span 收进容器内部滚动区。
    <div
      className={cn(
        'relative w-full max-w-full overflow-x-auto rounded-lg border border-border bg-card shadow-card',
        className,
      )}
      aria-busy={refreshing}
    >
      {rows.length > 0 ? (
        <div className="flex items-center justify-between border-b border-border bg-muted/40 px-3 py-1 text-2xs text-subtle sm:hidden">
          <span>左右滑动查看完整列</span>
          <span className="num">共 {rows.length} 条</span>
        </div>
      ) : null}
      <Table>
        <TableHead>
          <TableRow className="hover:bg-transparent">
            {table.getHeaderGroups()[0]?.headers.map((header, i) => {
              const col = columns[i];
              const numeric = col?.numeric === true;
              const sortable = col?.sortValue !== undefined;
              const sorted = header.column.getIsSorted();
              return (
                <TableHeaderCell
                  key={header.id}
                  className={cn(numeric && 'text-right num', col?.headerClassName)}
                  aria-sort={sorted === 'asc' ? 'ascending' : sorted === 'desc' ? 'descending' : 'none'}
                >
                  {sortable ? (
                    <button
                      type="button"
                      onClick={header.column.getToggleSortingHandler()}
                      className={cn(
                        'inline-flex items-center gap-1 rounded-sm',
                        'hover:text-foreground focus-visible:text-foreground',
                        numeric && 'w-full justify-end',
                      )}
                    >
                      <span>{col?.header}</span>
                      {sorted === 'asc' ? (
                        <ArrowUp className="h-3 w-3" aria-hidden="true" />
                      ) : sorted === 'desc' ? (
                        <ArrowDown className="h-3 w-3" aria-hidden="true" />
                      ) : (
                        <ArrowUpDown className="h-3 w-3 opacity-40" aria-hidden="true" />
                      )}
                      <span className="sr-only">，点击切换排序</span>
                    </button>
                  ) : (
                    col?.header
                  )}
                  {col?.srOnlyHeader !== undefined ? (
                    <span className="sr-only">{col.srOnlyHeader}</span>
                  ) : null}
                </TableHeaderCell>
              );
            })}
          </TableRow>
        </TableHead>
        <TableBody className={cn(refreshing && 'opacity-60 transition-opacity duration-150')}>
          {table.getRowModel().rows.map((row) => (
            <TableRow
              key={row.id}
              className={cn(onRowClick !== undefined && 'cursor-pointer hover:bg-muted')}
              onClick={onRowClick ? () => onRowClick(row.original) : undefined}
              aria-label={rowAriaLabel?.(row.original)}
              tabIndex={onRowClick !== undefined ? 0 : undefined}
              onKeyDown={
                onRowClick
                  ? (e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        onRowClick(row.original);
                      }
                    }
                  : undefined
              }
            >
              {row.getAllCells().map((cell, i) => {
                const numeric = columns[i]?.numeric === true;
                return (
                  <TableCell
                    key={cell.id}
                    className={cn(numeric && 'text-right num', columns[i]?.cellClassName)}
                  >
                    {flexRender(cell.column.columnDef.cell, cell.getContext())}
                  </TableCell>
                );
              })}
            </TableRow>
          ))}
        </TableBody>
      </Table>
      <span className="sr-only" role="status">
        共 {rows.length} 条记录
      </span>
    </div>
  );
}
