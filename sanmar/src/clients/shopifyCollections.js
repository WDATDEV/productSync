import { request, graphqlRequest, toProductGid, toCollectionGid } from "./shopifyTransport.js";

export async function createCollection(title) {
  const json = await request("POST", "/custom_collections.json", {
    custom_collection: { title },
  });
  return json.custom_collection;
}

export async function updateCollection(collectionId, title) {
  const json = await request("PUT", `/custom_collections/${collectionId}.json`, {
    custom_collection: { id: collectionId, title },
  });
  return json.custom_collection;
}

const COLLECTION_ADD_PRODUCTS_MUTATION = `
  mutation collectionAddProductsV2($id: ID!, $productIds: [ID!]!) {
    collectionAddProductsV2(id: $id, productIds: $productIds) {
      job { id }
      userErrors { field message }
    }
  }
`;

export async function addProductsToCollection(collectionId, productIds) {
  const collectionGid = toCollectionGid(collectionId);

  for (let i = 0; i < productIds.length; i += 250) {
    const chunk = productIds.slice(i, i + 250).map(toProductGid);
    const data = await graphqlRequest(COLLECTION_ADD_PRODUCTS_MUTATION, { id: collectionGid, productIds: chunk });
    const errors = data.collectionAddProductsV2.userErrors;
    if (errors.length > 0) {
      console.warn(`Errors adding products to collection ${collectionId}:`, errors);
    }
  }
}
