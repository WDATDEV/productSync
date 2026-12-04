import { Form, useLocation, useSubmit } from "react-router";

interface Props {
  q: string;
  category: string;
  categories: string[];
}

/**
 * GET form: filters live in the URL, so they are bookmarkable and server-validated.
 * Every option has a non-empty value — Polaris <s-select> submits the option's
 * label when the value is "" (that sent category="All categories" and matched nothing).
 */
export function ProductFilters({ q, category, categories }: Props) {
  const submit = useSubmit();
  const { pathname } = useLocation();
  const filtered = Boolean(q) || Boolean(category);

  const onChange = (e: Event) => {
    const form = (e.currentTarget as HTMLElement).closest("form");
    if (form) submit(form, { replace: true });
  };

  return (
    <Form method="get">
      <s-query-container>
        <s-grid
          gridTemplateColumns="@container (inline-size > 760px) 2fr 1fr auto, 1fr"
          gap="base"
          alignItems="end"
        >
          <s-search-field name="q" label="Search" placeholder="Title, style or code" value={q} />
          <s-select name="category" label="Category" value={category || "all"} onChange={onChange}>
            <s-option value="all">All categories</s-option>
            {categories.map((c) => (
              <s-option key={c} value={c}>
                {c}
              </s-option>
            ))}
          </s-select>
          <s-stack direction="inline" gap="small-200">
            <s-button type="submit" variant="primary">
              Search
            </s-button>
            {filtered && <s-button href={pathname}>Clear filters</s-button>}
          </s-stack>
        </s-grid>
      </s-query-container>
    </Form>
  );
}
