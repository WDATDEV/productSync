import type { HeadersFunction, LoaderFunctionArgs } from "react-router";
import { useLoaderData } from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";
import { requireAdmin } from "../.server/auth/guard";
import { handle } from "../.server/http/errors";
import { jobService } from "../.server/services/jobService";
import { JobTable } from "../modules/jobs/JobTable";

export const loader = async ({ request }: LoaderFunctionArgs) =>
  handle(async () => {
    const admin = await requireAdmin(request);
    return { jobs: await jobService.list(admin) };
  });

export default function JobsPage() {
  const { jobs } = useLoaderData<typeof loader>();
  return (
    <s-page heading="Sync history" inlineSize="large">
      <s-section>
        <JobTable jobs={jobs} />
      </s-section>
    </s-page>
  );
}

export const headers: HeadersFunction = (headersArgs) => boundary.headers(headersArgs);
