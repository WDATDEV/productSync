import type { HeadersFunction, LoaderFunctionArgs } from "react-router";
import { useLoaderData } from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";
import { requireAdmin } from "../.server/auth/guard";
import { handle } from "../.server/http/errors";
import { catalogService } from "../.server/services/catalogService";
import { healthService } from "../.server/services/healthService";
import { jobService } from "../.server/services/jobService";
import { ApiSecurityCard } from "../modules/dashboard/ApiSecurityCard";
import { SystemHealthCard } from "../modules/dashboard/SystemHealthCard";
import { VendorCard } from "../modules/dashboard/VendorCard";
import { JobTable } from "../modules/jobs/JobTable";

export const loader = async ({ request }: LoaderFunctionArgs) =>
  handle(async () => {
    const admin = await requireAdmin(request);
    const [vendors, jobs, security] = await Promise.all([
      catalogService.vendorSummaries(admin),
      jobService.list(admin),
      healthService.securityOverview(),
    ]);
    const health = await healthService.systemHealth(admin, vendors);
    return { vendors, jobs: jobs.slice(0, 8), health, security };
  });

/** Two columns on wide screens, one column when the admin frame is narrow. */
const TWO_UP = "@container (inline-size > 900px) 1fr 1fr, 1fr";

export default function Dashboard() {
  const { vendors, jobs, health, security } = useLoaderData<typeof loader>();
  return (
    <s-page heading="Vendor sync">
      <s-query-container>
        <s-stack direction="block" gap="base">
          <s-grid gridTemplateColumns={TWO_UP} gap="base">
            <SystemHealthCard health={health} />
            <ApiSecurityCard security={security} />
          </s-grid>
          <s-grid gridTemplateColumns={TWO_UP} gap="base">
            {vendors.map((summary) => (
              <VendorCard key={summary.vendor} summary={summary} />
            ))}
          </s-grid>
        </s-stack>
      </s-query-container>
      <s-section heading="Recent syncs">
        <JobTable jobs={jobs} />
      </s-section>
    </s-page>
  );
}

export const headers: HeadersFunction = (headersArgs) => boundary.headers(headersArgs);
