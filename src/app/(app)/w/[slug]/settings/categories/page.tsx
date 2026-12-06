import { requireWorkspace } from "@/platform/auth/session";
import { listCategories, listRules } from "@/modules/expenses/service";
import { ActionForm, SelectField, SubmitButton, TextField } from "@/components/form";
import { Badge, Button, Card, CardHeader, Table, Td, Th } from "@/components/ui/primitives";
import { archiveCategoryAction, createCategoryAction, createRuleAction, deleteRuleAction } from "../../_actions/settings";

export const dynamic = "force-dynamic";

export default async function CategoriesPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const ctx = await requireWorkspace(slug);
  const [categories, rules] = await Promise.all([listCategories(ctx, { includeArchived: true }), listRules(ctx)]);
  const canCategories = ctx.permissions.has("categories.manage");
  const canRules = ctx.permissions.has("rules.manage");
  const active = categories.filter((c) => !c.archivedAt);
  return (
    <div className="space-y-6">
      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader title="Expense categories" />
          <ul className="divide-y divide-line text-sm">
            {categories.map((c) => (
              <li key={c.id} className="flex items-center justify-between px-5 py-2.5">
                <span>
                  {c.name} {c.isSystem ? <Badge className="ml-1">system</Badge> : null}
                  {c.archivedAt ? <Badge className="ml-1">archived</Badge> : null}
                </span>
                {canCategories && !c.isSystem ? (
                  <form action={archiveCategoryAction.bind(null, slug, c.id, !c.archivedAt)}>
                    <Button type="submit" size="sm" variant="ghost">
                      {c.archivedAt ? "Restore" : "Archive"}
                    </Button>
                  </form>
                ) : null}
              </li>
            ))}
          </ul>
        </Card>
        {canCategories ? (
          <Card className="p-5">
            <ActionForm action={createCategoryAction.bind(null, slug)} className="space-y-3">
              <p className="font-medium">Add category</p>
              <TextField name="name" label="Name" required maxLength={60} />
              <SubmitButton>Add</SubmitButton>
            </ActionForm>
          </Card>
        ) : null}
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader title="Categorization rules" description="Checked in priority order (lowest first); the first match suggests the category. No regular expressions." />
          {rules.length === 0 ? (
            <p className="px-5 py-4 text-sm text-muted">No rules yet. Suggestions also learn from categories you chose before.</p>
          ) : (
            <Table>
              <thead>
                <tr>
                  <Th>Priority</Th>
                  <Th>Match</Th>
                  <Th>Category</Th>
                  <Th />
                </tr>
              </thead>
              <tbody>
                {rules.map((r) => (
                  <tr key={r.id}>
                    <Td className="tabular">{r.priority}</Td>
                    <Td>
                      {r.matchField.toLowerCase()} {r.matchType.replace("_", " ").toLowerCase()} <code className="rounded bg-canvas px-1">{r.pattern}</code>
                    </Td>
                    <Td>{r.category.name}</Td>
                    <Td className="text-right">
                      {canRules ? (
                        <form action={deleteRuleAction.bind(null, slug, r.id)}>
                          <Button type="submit" size="sm" variant="ghost">
                            Delete
                          </Button>
                        </form>
                      ) : null}
                    </Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
        </Card>
        {canRules ? (
          <Card className="p-5">
            <ActionForm action={createRuleAction.bind(null, slug)} className="space-y-3">
              <p className="font-medium">Add rule</p>
              <SelectField name="matchField" label="Field" options={[{ value: "PAYEE", label: "Payee" }, { value: "DESCRIPTION", label: "Description" }]} />
              <SelectField
                name="matchType"
                label="Match"
                options={[
                  { value: "CONTAINS", label: "contains" },
                  { value: "STARTS_WITH", label: "starts with" },
                  { value: "EQUALS", label: "equals" },
                ]}
              />
              <TextField name="pattern" label="Text" required placeholder="netflix" />
              <SelectField name="categoryId" label="Category" options={active.map((c) => ({ value: c.id, label: c.name }))} />
              <TextField name="priority" label="Priority" type="number" defaultValue="100" />
              <SubmitButton>Add rule</SubmitButton>
            </ActionForm>
          </Card>
        ) : null}
      </div>
    </div>
  );
}
