import Link from "next/link";
import { ArrowLeft, ChevronDown, Plus, Trash2 } from "lucide-react";

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { PageNotice, firstParam } from "@/components/page-notice";
import { requireOwner } from "@/lib/auth/session";
import { query } from "@/lib/db/server";
import {
  createOptionAction,
  createOptionGroupAction,
  deleteOptionAction,
  deleteOptionGroupAction,
  updateOptionAction,
  updateOptionGroupAction,
} from "@/lib/storefront/option-actions";

export const instant = false;

export const metadata = {
  title: "Customization options",
  robots: { index: false, follow: false },
};

export default async function CustomOptionsAdminPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requireOwner();
  const params = await searchParams;
  const [groupsResult, optionsResult, categoriesResult, materialsResult, customSettingResult] = await Promise.all([
    query<{
      id: string;
      name: string;
      input_type: "single" | "multi";
      is_required: boolean;
      applies_to_category_id: string | null;
      sort_order: number;
      is_active: boolean;
    }>(
      `select id, name, input_type, is_required, applies_to_category_id, sort_order, is_active
         from option_groups order by sort_order, name`,
    ),
    query<{
      id: string;
      group_id: string;
      name: string;
      swatch_hex: string | null;
      material_id: string | null;
      sort_order: number;
      is_active: boolean;
    }>(
      `select id, group_id, name, swatch_hex, material_id, sort_order, is_active
         from options order by sort_order, name`,
    ),
    query<{ id: string; name: string; code: string }>(
      `select id, name, code from categories where archived_at is null order by sort_order, code`,
    ),
    query<{ id: string; name: string; stock_unit: string }>(
      `select id, name, stock_unit from materials where is_active order by lower(name)`,
    ),
    query<{ value: unknown }>(`select value from settings where key = 'custom_orders_enabled'`),
  ]);

  const groups = groupsResult.rows;
  const optionsByGroup = new Map<string, typeof optionsResult.rows>();
  for (const option of optionsResult.rows) {
    const list = optionsByGroup.get(option.group_id) ?? [];
    list.push(option);
    optionsByGroup.set(option.group_id, list);
  }
  const categories = categoriesResult.rows;
  const materials = materialsResult.rows;
  const customOrdersEnabled = customSettingResult.rows[0]?.value !== false;

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <Link
            href="/admin/storefront"
            className="inline-flex min-h-10 items-center gap-1.5 text-sm font-medium text-muted-foreground hover:text-foreground"
          >
            <ArrowLeft className="size-4" aria-hidden="true" />
            Storefront
          </Link>
          <h1 className="mt-2 font-heading text-2xl font-semibold tracking-tight">
            Customization option groups
          </h1>
          <p className="mt-1 max-w-3xl text-sm text-muted-foreground">
            Configure the choices customers see on the{" "}
            <Link href="/customize" className="text-brand-plum underline-offset-4 hover:underline">
              custom design request
            </Link>{" "}
            page (FR-CUS-02): Main flower, Flower color, Wrapper type, Wrapper color, Ribbon, Fillers
            and Add-ons. Required groups must be chosen before submitting; inactive groups/options
            are hidden. No prices are shown for custom requests — staff quote every order.
          </p>
        </div>
      </div>

      <PageNotice notice={firstParam(params.notice)} error={firstParam(params.error)} />

      {!customOrdersEnabled ? (
        <p className="rounded-xl border border-warning/40 bg-warning/10 px-3 py-2 text-sm text-warning">
          Custom order requests are currently turned off in{" "}
          <Link href="/admin/storefront" className="font-semibold underline underline-offset-4">
            Storefront settings
          </Link>
          . Existing option groups are kept here and the storefront Custom page/buttons are hidden
          until you enable the feature.
        </p>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Add option group</CardTitle>
        </CardHeader>
        <CardContent>
          <form action={createOptionGroupAction} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
            <label className="flex flex-col gap-1 text-xs font-semibold sm:col-span-2">
              Group name
              <input
                name="name"
                required
                placeholder="e.g. Wrapper color"
                className="min-h-11 rounded-xl border border-input bg-background px-3 text-sm font-normal"
              />
            </label>
            <label className="flex flex-col gap-1 text-xs font-semibold">
              Choice type
              <select
                name="input_type"
                defaultValue="single"
                className="min-h-11 rounded-xl border border-input bg-background px-3 text-sm font-normal"
              >
                <option value="single">Choose one</option>
                <option value="multi">Choose any</option>
              </select>
            </label>
            <label className="flex flex-col gap-1 text-xs font-semibold">
              Applies to
              <select
                name="applies_to_category_id"
                defaultValue=""
                className="min-h-11 rounded-xl border border-input bg-background px-3 text-sm font-normal"
              >
                <option value="">All designs / Build your own</option>
                {categories.map((category) => (
                  <option key={category.id} value={category.id}>
                    {category.code} · {category.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1 text-xs font-semibold">
              Sort order
              <input
                name="sort_order"
                type="number"
                defaultValue={groups.length + 1}
                className="min-h-11 rounded-xl border border-input bg-background px-3 text-sm font-normal"
              />
            </label>
            <div className="flex flex-col gap-2">
              <label className="flex min-h-9 items-center gap-2 text-xs font-semibold">
                <input type="checkbox" name="is_required" className="size-4 accent-primary" />
                Required
              </label>
              <label className="flex min-h-9 items-center gap-2 text-xs font-semibold">
                <input
                  type="checkbox"
                  name="is_active"
                  defaultChecked
                  className="size-4 accent-primary"
                />
                Active
              </label>
            </div>
            <div className="sm:col-span-2 lg:col-span-6">
              <button
                type="submit"
                className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground hover:bg-primary-hover"
              >
                <Plus className="size-4" aria-hidden="true" />
                Add option group
              </button>
            </div>
          </form>
        </CardContent>
      </Card>

      {groups.length === 0 ? (
        <Card>
          <CardContent className="py-6 text-sm text-muted-foreground">
            No option groups yet. Add one above (or re-run the migration seed) so customers can
            choose customization options.
          </CardContent>
        </Card>
      ) : (
        groups.map((group) => {
          const groupOptions = optionsByGroup.get(group.id) ?? [];
          return (
            <details
              key={group.id}
              className="group rounded-2xl border border-border bg-card shadow-sm"
            >
              <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-4 py-4 sm:px-5">
                <span className="min-w-0">
                  <span className="block text-base font-semibold">
                    {group.name}{" "}
                    {!group.is_active ? (
                      <span className="ml-1 text-xs font-medium text-destructive">Inactive</span>
                    ) : null}
                  </span>
                  <span className="mt-0.5 block text-xs text-muted-foreground">
                    {group.input_type === "single" ? "Choose one" : "Choose any"} ·{" "}
                    {group.is_required ? "Required" : "Optional"} · {groupOptions.length} option
                    {groupOptions.length === 1 ? "" : "s"} · click to expand/collapse
                  </span>
                </span>
                <ChevronDown
                  className="size-5 shrink-0 text-muted-foreground transition-transform group-open:rotate-180"
                  aria-hidden="true"
                />
              </summary>
              <div className="flex flex-col gap-5 border-t border-border px-4 py-4 sm:px-5">
                <div className="flex justify-end">
                  <form action={deleteOptionGroupAction}>
                    <input type="hidden" name="group_id" value={group.id} />
                    <button
                      type="submit"
                      className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-destructive/40 bg-destructive/5 px-3 text-xs font-semibold text-destructive hover:bg-destructive/10"
                    >
                      <Trash2 className="size-3.5" aria-hidden="true" />
                      Delete group
                    </button>
                  </form>
                </div>
                <form action={updateOptionGroupAction} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
                  <input type="hidden" name="group_id" value={group.id} />
                  <label className="flex flex-col gap-1 text-xs font-semibold sm:col-span-2">
                    Group name
                    <input
                      name="name"
                      required
                      defaultValue={group.name}
                      className="min-h-11 rounded-xl border border-input bg-background px-3 text-sm font-normal"
                    />
                  </label>
                  <label className="flex flex-col gap-1 text-xs font-semibold">
                    Choice type
                    <select
                      name="input_type"
                      defaultValue={group.input_type}
                      className="min-h-11 rounded-xl border border-input bg-background px-3 text-sm font-normal"
                    >
                      <option value="single">Choose one</option>
                      <option value="multi">Choose any</option>
                    </select>
                  </label>
                  <label className="flex flex-col gap-1 text-xs font-semibold">
                    Applies to
                    <select
                      name="applies_to_category_id"
                      defaultValue={group.applies_to_category_id ?? ""}
                      className="min-h-11 rounded-xl border border-input bg-background px-3 text-sm font-normal"
                    >
                      <option value="">All designs / Build your own</option>
                      {categories.map((category) => (
                        <option key={category.id} value={category.id}>
                          {category.code} · {category.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="flex flex-col gap-1 text-xs font-semibold">
                    Sort order
                    <input
                      name="sort_order"
                      type="number"
                      defaultValue={group.sort_order}
                      className="min-h-11 rounded-xl border border-input bg-background px-3 text-sm font-normal"
                    />
                  </label>
                  <div className="flex flex-col gap-2">
                    <label className="flex min-h-9 items-center gap-2 text-xs font-semibold">
                      <input
                        type="checkbox"
                        name="is_required"
                        defaultChecked={group.is_required}
                        className="size-4 accent-primary"
                      />
                      Required
                    </label>
                    <label className="flex min-h-9 items-center gap-2 text-xs font-semibold">
                      <input
                        type="checkbox"
                        name="is_active"
                        defaultChecked={group.is_active}
                        className="size-4 accent-primary"
                      />
                      Active
                    </label>
                  </div>
                  <div className="sm:col-span-2 lg:col-span-6">
                    <button
                      type="submit"
                      className="inline-flex min-h-11 items-center rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground hover:bg-primary-hover"
                    >
                      Save group
                    </button>
                  </div>
                </form>

                <div className="border-t border-border pt-4">
                  <h3 className="text-sm font-semibold">Options ({groupOptions.length})</h3>
                  {groupOptions.length === 0 ? (
                    <p className="mt-1 text-xs text-muted-foreground">No options yet.</p>
                  ) : (
                    <ul className="mt-2 flex flex-col gap-2">
                      {groupOptions.map((option) => (
                        <li
                          key={option.id}
                          className="rounded-xl border border-border bg-background p-3"
                        >
                          <form
                            action={updateOptionAction}
                            className="grid gap-2 sm:grid-cols-2 lg:grid-cols-6"
                          >
                            <input type="hidden" name="option_id" value={option.id} />
                            <label className="flex flex-col gap-1 text-xs font-semibold sm:col-span-2">
                              Option name
                              <input
                                name="name"
                                required
                                defaultValue={option.name}
                                className="min-h-11 rounded-xl border border-input bg-background px-3 text-sm font-normal"
                              />
                            </label>
                            <label className="flex flex-col gap-1 text-xs font-semibold">
                              Swatch (#RRGGBB)
                              <input
                                name="swatch_hex"
                                defaultValue={option.swatch_hex ?? ""}
                                placeholder="#E8127E"
                                className="min-h-11 rounded-xl border border-input bg-background px-3 font-mono text-sm font-normal"
                              />
                            </label>
                            <label className="flex flex-col gap-1 text-xs font-semibold sm:col-span-2">
                              Linked material (optional)
                              <select
                                name="material_id"
                                defaultValue={option.material_id ?? ""}
                                className="min-h-11 rounded-xl border border-input bg-background px-3 text-sm font-normal"
                              >
                                <option value="">None</option>
                                {materials.map((material) => (
                                  <option key={material.id} value={material.id}>
                                    {material.name} ({material.stock_unit})
                                  </option>
                                ))}
                              </select>
                            </label>
                            <label className="flex flex-col gap-1 text-xs font-semibold">
                              Sort order
                              <input
                                name="sort_order"
                                type="number"
                                defaultValue={option.sort_order}
                                className="min-h-11 rounded-xl border border-input bg-background px-3 text-sm font-normal"
                              />
                            </label>
                            <div className="flex flex-wrap items-center gap-3 sm:col-span-2 lg:col-span-6">
                              <label className="flex items-center gap-2 text-xs font-semibold">
                                <input
                                  type="checkbox"
                                  name="is_active"
                                  defaultChecked={option.is_active}
                                  className="size-4 accent-primary"
                                />
                                Active
                              </label>
                              <button
                                type="submit"
                                className="inline-flex min-h-10 items-center rounded-lg bg-primary px-3.5 text-xs font-semibold text-primary-foreground hover:bg-primary-hover"
                              >
                                Save option
                              </button>
                            </div>
                          </form>
                          <form action={deleteOptionAction} className="mt-2">
                            <input type="hidden" name="option_id" value={option.id} />
                            <button
                              type="submit"
                              className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-destructive/40 bg-destructive/5 px-3 text-xs font-semibold text-destructive hover:bg-destructive/10"
                            >
                              <Trash2 className="size-3.5" aria-hidden="true" />
                              Delete option
                            </button>
                          </form>
                        </li>
                      ))}
                    </ul>
                  )}

                  <form
                    action={createOptionAction}
                    className="mt-3 grid gap-2 rounded-xl border border-dashed border-border p-3 sm:grid-cols-2 lg:grid-cols-6"
                  >
                    <input type="hidden" name="group_id" value={group.id} />
                    <label className="flex flex-col gap-1 text-xs font-semibold sm:col-span-2">
                      New option name
                      <input
                        name="name"
                        required
                        placeholder="e.g. Sage green"
                        className="min-h-11 rounded-xl border border-input bg-background px-3 text-sm font-normal"
                      />
                    </label>
                    <label className="flex flex-col gap-1 text-xs font-semibold">
                      Swatch (#RRGGBB)
                      <input
                        name="swatch_hex"
                        placeholder="#E8127E"
                        className="min-h-11 rounded-xl border border-input bg-background px-3 font-mono text-sm font-normal"
                      />
                    </label>
                    <label className="flex flex-col gap-1 text-xs font-semibold sm:col-span-2">
                      Linked material (optional)
                      <select
                        name="material_id"
                        defaultValue=""
                        className="min-h-11 rounded-xl border border-input bg-background px-3 text-sm font-normal"
                      >
                        <option value="">None</option>
                        {materials.map((material) => (
                          <option key={material.id} value={material.id}>
                            {material.name} ({material.stock_unit})
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="flex flex-col gap-1 text-xs font-semibold">
                      Sort order
                      <input
                        name="sort_order"
                        type="number"
                        defaultValue={groupOptions.length + 1}
                        className="min-h-11 rounded-xl border border-input bg-background px-3 text-sm font-normal"
                      />
                    </label>
                    <div className="flex flex-wrap items-center gap-3 sm:col-span-2 lg:col-span-6">
                      <label className="flex items-center gap-2 text-xs font-semibold">
                        <input
                          type="checkbox"
                          name="is_active"
                          defaultChecked
                          className="size-4 accent-primary"
                        />
                        Active
                      </label>
                      <button
                        type="submit"
                        className="inline-flex min-h-10 items-center gap-1.5 rounded-lg bg-primary px-3.5 text-xs font-semibold text-primary-foreground hover:bg-primary-hover"
                      >
                        <Plus className="size-3.5" aria-hidden="true" />
                        Add option
                      </button>
                    </div>
                  </form>
                </div>
              </div>
            </details>
          );
        })
      )}
    </div>
  );
}
