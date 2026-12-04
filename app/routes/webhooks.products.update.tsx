import type { ActionFunctionArgs } from "react-router";
import { authenticate } from "../shopify.server";

export const action = async ({ request }: ActionFunctionArgs) => {
  // authenticate.webhook verifies the HMAC signature; unsigned calls are rejected.
  const { shop, topic, payload } = await authenticate.webhook(request);

  // Log the event, not the payload (product data can include merchant details).
  const id = (payload as { admin_graphql_api_id?: string } | null)?.admin_graphql_api_id ?? "unknown";
  console.log(`Received ${topic} event for ${shop} (${id})`);

  return new Response(null, { status: 200 });
};
