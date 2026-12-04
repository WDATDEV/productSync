import type { LoaderFunctionArgs } from "react-router";
import { redirect } from "react-router";

/**
 * App root ("/"). This is an internal, embedded-only app, so there is no public
 * landing page or "enter your shop domain" login form (the template's form let
 * anyone start an install flow for any store).
 *
 * Every request goes to /app, keeping the query string. Inside Shopify admin,
 * /app's authenticate.admin() restores the store session — including when the
 * iframe was loaded without shop/host parameters, where it renders App Bridge
 * to fetch them. Outside the admin it never returns dashboard data.
 */
export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { search } = new URL(request.url);
  throw redirect(`/app${search}`);
};
