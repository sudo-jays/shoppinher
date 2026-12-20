import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { requireOwner } from "@/lib/auth/session";
import { query } from "@/lib/db/server";

export const instant = false;

interface AuditRow {
  id: string;
  at: Date | string;
  actor_kind: string;
  actor_email: string | null;
  branch_code: string | null;
  table_name: string;
  row_id: string | null;
  action: string;
  old_data: unknown;
  new_data: unknown;
  reason: string | null;
}

function firstParam(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return value[0] ?? "";
  return value ?? "";
}

function isValidDate(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value);
}

function formatManilaDateTime(value: Date | string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return new Intl.DateTimeFormat("en-PH", {
    timeZone: "Asia/Manila",
    year: "numeric",
    month: "short",
    day: "2-digit",
    hour: "numeric",
    minute: "2-digit",
  }).format(date);
}

export default async function AuditPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requireOwner();
  const params = await searchParams;

  const tableFilter = firstParam(params.table).trim();
  const actionFilter = firstParam(params.action).trim();
  const rowFilter = firstParam(params.row).trim();
  const fromDate = firstParam(params.from).trim();
  const toDate = firstParam(params.to).trim();

  const tablesResult = await query<{ table_name: string }>(
    `select distinct table_name from audit_log order by table_name`,
  );

  const conditions: string[] = [];
  const values: unknown[] = [];
  const add = (sql: string, value: unknown) => {
    values.push(value);
    conditions.push(sql.replace("$?", `$${values.length}`));
  };

  if (tableFilter) add("al.table_name = $?", tableFilter);
  if (actionFilter) add("al.action = $?", actionFilter);
  if (rowFilter) add("al.row_id ilike $?", `%${rowFilter}%`);
  if (isValidDate(fromDate)) {
    add("al.at >= ($?::date::timestamp at time zone 'Asia/Manila')", fromDate);
  }
  if (isValidDate(toDate)) {
    add("al.at < (($?::date + 1)::timestamp at time zone 'Asia/Manila')", toDate);
  }

  const where = conditions.length > 0 ? `where ${conditions.join(" and ")}` : "";
  const rowsResult = await query<AuditRow>(
    `select al.id, al.at, al.actor_kind, sp.email as actor_email, b.code as branch_code,
            al.table_name, al.row_id, al.action, al.old_data, al.new_data, al.reason
     from audit_log al
     left join staff_profiles sp on sp.user_id = al.actor_user_id
     left join branches b on b.id = al.branch_id
     ${where}
     order by al.id desc
     limit 100`,
    values,
  );

  const rows = rowsResult.rows;

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-6">
      <div>
        <h1 className="font-heading text-2xl font-semibold tracking-tight">Audit log</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Insert-only record of changes to tracked tables. Showing the latest 100 matching rows.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Filters</CardTitle>
        </CardHeader>
        <CardContent>
          <form method="get" action="/admin/audit" className="flex flex-wrap items-end gap-3">
            <div className="flex flex-col gap-1">
              <label htmlFor="audit-table" className="text-xs font-medium text-muted-foreground">
                Table
              </label>
              <select
                id="audit-table"
                name="table"
                defaultValue={tableFilter}
                className="h-9 rounded-lg border border-input bg-background px-2 text-sm"
              >
                <option value="">All tables</option>
                {tablesResult.rows.map((row) => (
                  <option key={row.table_name} value={row.table_name}>
                    {row.table_name}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor="audit-action" className="text-xs font-medium text-muted-foreground">
                Action
              </label>
              <select
                id="audit-action"
                name="action"
                defaultValue={actionFilter}
                className="h-9 rounded-lg border border-input bg-background px-2 text-sm"
              >
                <option value="">All actions</option>
                <option value="insert">Insert</option>
                <option value="update">Update</option>
                <option value="delete">Delete</option>
              </select>
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor="audit-row" className="text-xs font-medium text-muted-foreground">
                Record ID
              </label>
              <input
                id="audit-row"
                name="row"
                defaultValue={rowFilter}
                placeholder="contains…"
                className="h-9 w-44 rounded-lg border border-input bg-background px-2 text-sm"
              />
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor="audit-from" className="text-xs font-medium text-muted-foreground">
                From date
              </label>
              <input
                id="audit-from"
                name="from"
                type="date"
                defaultValue={isValidDate(fromDate) ? fromDate : ""}
                className="h-9 rounded-lg border border-input bg-background px-2 text-sm"
              />
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor="audit-to" className="text-xs font-medium text-muted-foreground">
                To date
              </label>
              <input
                id="audit-to"
                name="to"
                type="date"
                defaultValue={isValidDate(toDate) ? toDate : ""}
                className="h-9 rounded-lg border border-input bg-background px-2 text-sm"
              />
            </div>
            <button
              type="submit"
              className="h-9 rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary-hover"
            >
              Apply
            </button>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Entries</CardTitle>
        </CardHeader>
        <CardContent>
          {rows.length === 0 ? (
            <p className="text-sm text-muted-foreground">No audit entries match these filters.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] text-left text-sm">
                <thead className="border-b border-border text-xs uppercase tracking-wide text-muted-foreground">
                  <tr>
                    <th className="px-2 py-2 font-medium">When</th>
                    <th className="px-2 py-2 font-medium">Actor</th>
                    <th className="px-2 py-2 font-medium">Table / record</th>
                    <th className="px-2 py-2 font-medium">Action</th>
                    <th className="px-2 py-2 font-medium">Details</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <tr key={row.id} className="border-b border-border/70 align-top last:border-0">
                      <td className="whitespace-nowrap px-2 py-2 text-xs">
                        {formatManilaDateTime(row.at)}
                      </td>
                      <td className="px-2 py-2 text-xs">
                        <p className="font-medium">{row.actor_email ?? row.actor_kind}</p>
                        <p className="text-muted-foreground">
                          {row.actor_kind}
                          {row.branch_code ? ` · ${row.branch_code}` : ""}
                        </p>
                      </td>
                      <td className="px-2 py-2 text-xs">
                        <p className="font-mono">{row.table_name}</p>
                        <p className="break-all font-mono text-muted-foreground">
                          {row.row_id ?? "—"}
                        </p>
                      </td>
                      <td className="px-2 py-2">
                        <Badge
                          variant={
                            row.action === "delete"
                              ? "destructive"
                              : row.action === "insert"
                                ? "secondary"
                                : "outline"
                          }
                        >
                          {row.action}
                        </Badge>
                      </td>
                      <td className="px-2 py-2 text-xs">
                        {row.reason ? <p className="mb-1">Reason: {row.reason}</p> : null}
                        <details>
                          <summary className="cursor-pointer text-brand-plum">View data</summary>
                          <pre className="mt-1 max-w-xs overflow-x-auto rounded bg-muted p-2 font-mono text-[11px] whitespace-pre-wrap">
                            {JSON.stringify(
                              { old: row.old_data, new: row.new_data },
                              null,
                              2,
                            )}
                          </pre>
                        </details>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
