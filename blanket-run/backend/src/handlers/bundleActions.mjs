// POST /bundles/{id}/acknowledge — volunteer chooses "Continue" after a needs-change
// POST /bundles/{id}/redirect    — volunteer redirects bundle to another open request
// POST /bundles/{id}/release   — volunteer gives a claim back
// POST /bundles/{id}/status    — mark PICKED_UP or DELIVERED
// GET  /me/pickups             — a volunteer's current claims (incl. needsReview)

import { TransactWriteItemsCommand, DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { marshall } from "@aws-sdk/util-dynamodb";
import { GetCommand, QueryCommand, UpdateCommand } from "@aws-sdk/lib-dynamodb";
import { ddb, TABLES, INDEXES } from "../lib/ddb.mjs";
import { ok, err, parseBody, requireFields, withErrorHandling } from "../lib/http.mjs";

const rawClient = new DynamoDBClient({});

const ALLOWED_TRANSITIONS = {
  CLAIMED: ["PICKED_UP"],
  PICKED_UP: ["DELIVERED"],
};

export const release = withErrorHandling(async (event) => {
  const bundleId = event.pathParameters?.id;
  if (!bundleId) return err(400, "Missing bundle id in path");

  const bundleRes = await ddb.send(new GetCommand({ TableName: TABLES.BUNDLES, Key: { bundleId } }));
  const bundle = bundleRes.Item;
  if (!bundle) return err(404, "Bundle not found");
  if (bundle.status !== "CLAIMED") return err(409, "Bundle is not claimed.");

  const oldReqRes = await ddb.send(
    new GetCommand({ TableName: TABLES.REQUESTS, Key: { requestId: bundle.requestId } })
  );
  const oldRequest = oldReqRes.Item;
  const newOldQty = Math.max(0, (oldRequest?.qtyCommitted ?? 0) - bundle.quantity);
  const newOldStatus =
    oldRequest?.status === "CANCELLED"
      ? "CANCELLED"
      : newOldQty >= (oldRequest?.qtyNeeded ?? 0)
        ? "FULFILLED"
        : newOldQty > 0
          ? "PARTIALLY_FULFILLED"
          : "OPEN";

  const now = new Date().toISOString();
  try {
      await rawClient.send(new TransactWriteItemsCommand({
          TransactItems: [
              {
                  Update: {
                      TableName: TABLES.BUNDLES,
                      Key: marshall({ bundleId }),
                      UpdateExpression: "SET #status = :available, updatedAt = :now REMOVE claimedBy, requestId, claimId, needsReview",
                      ConditionExpression: "#status = :claimed",
                      ExpressionAttributeNames: { "#status": "status" },
                      ExpressionAttributeValues: marshall({ ":available": "AVAILABLE", ":claimed": "CLAIMED", ":now": now })
                  }
              },
              {
                  Update: {
                      TableName: TABLES.REQUESTS,
                      Key: marshall({ requestId: bundle.requestId }),
                      UpdateExpression: "SET qtyCommitted = qtyCommitted - :qty, #status = :newStatus, updatedAt = :now",
                      ConditionExpression: "attribute_exists(requestId) AND qtyCommitted >= :qty",
                      ExpressionAttributeNames: { "#status": "status" },
                      ExpressionAttributeValues: marshall({ ":qty": bundle.quantity, ":newStatus": newOldStatus, ":now": now })
                  }
              }
          ]
      }));
  } catch (e) {
      if (e.name === "TransactionCanceledException") {
          return err(409, "Bundle could not be released.");
      }
      throw e;
  }

  return ok({ bundleId, status: "AVAILABLE" });
});

export const updateStatus = withErrorHandling(async (event) => {
  const bundleId = event.pathParameters?.id;
  if (!bundleId) return err(400, "Missing bundle id in path");

  const body = parseBody(event);
  const target = body.status;
  if (!target || !["PICKED_UP", "DELIVERED"].includes(target)) {
    return err(400, "status must be PICKED_UP or DELIVERED");
  }

  const requiredCurrent = target === "PICKED_UP" ? "CLAIMED" : "PICKED_UP";
  if (!ALLOWED_TRANSITIONS[requiredCurrent]?.includes(target)) {
    return err(400, "Invalid status transition");
  }

  const now = new Date().toISOString();
  try {
    const res = await ddb.send(
      new UpdateCommand({
        TableName: TABLES.BUNDLES,
        Key: { bundleId },
        UpdateExpression: "SET #status = :target, updatedAt = :now",
        ConditionExpression: "#status = :required",
        ExpressionAttributeNames: { "#status": "status" },
        ExpressionAttributeValues: { ":target": target, ":required": requiredCurrent, ":now": now },
        ReturnValues: "ALL_NEW",
      })
    );
    return ok({ bundle: res.Attributes });
  } catch (e) {
    if (e.name === "ConditionalCheckFailedException") {
      return err(409, `Bundle must be ${requiredCurrent} to move to ${target}.`);
    }
    throw e;
  }
});

export const acknowledge = withErrorHandling(async (event) => {
  const bundleId = event.pathParameters?.id;
  if (!bundleId) return err(400, "Missing bundle id in path");

  const bundleRes = await ddb.send(new GetCommand({ TableName: TABLES.BUNDLES, Key: { bundleId } }));
  const bundle = bundleRes.Item;
  if (!bundle) return err(404, "Bundle not found");
  if (!["CLAIMED", "PICKED_UP"].includes(bundle.status)) {
    return err(409, "Bundle must be CLAIMED or PICKED_UP to acknowledge");
  }

  const volunteerId = event.requestContext?.authorizer?.jwt?.claims?.sub ?? parseBody(event).volunteerId;
  if (volunteerId && bundle.claimedBy && bundle.claimedBy !== volunteerId) {
    return err(403, "Not authorized to acknowledge this bundle");
  }

  const now = new Date().toISOString();
  const res = await ddb.send(
    new UpdateCommand({
      TableName: TABLES.BUNDLES,
      Key: { bundleId },
      UpdateExpression: "SET needsReview = :false, updatedAt = :now",
      ConditionExpression: "#status IN (:claimed, :pickedUp)",
      ExpressionAttributeNames: { "#status": "status" },
      ExpressionAttributeValues: { ":false": false, ":now": now, ":claimed": "CLAIMED", ":pickedUp": "PICKED_UP" },
      ReturnValues: "ALL_NEW",
    })
  );

  return ok({
    bundleId: res.Attributes.bundleId,
    status: res.Attributes.status,
    requestId: res.Attributes.requestId,
    needsReview: res.Attributes.needsReview,
  });
});

export const redirect = withErrorHandling(async (event) => {
  const bundleId = event.pathParameters?.id;
  if (!bundleId) return err(400, "Missing bundle id in path");

  const body = parseBody(event);
  requireFields(body, ["targetRequestId"]);
  const { targetRequestId } = body;

  const volunteerId = event.requestContext?.authorizer?.jwt?.claims?.sub ?? body.volunteerId;

  // Fetch bundle, old request, and target request
  const bundleRes = await ddb.send(new GetCommand({ TableName: TABLES.BUNDLES, Key: { bundleId } }));
  const bundle = bundleRes.Item;
  if (!bundle) return err(404, "Bundle not found");
  if (!["CLAIMED", "PICKED_UP"].includes(bundle.status)) {
    return err(409, "Bundle must be CLAIMED or PICKED_UP to redirect");
  }
  if (volunteerId && bundle.claimedBy && bundle.claimedBy !== volunteerId) {
    return err(403, "Not authorized to redirect this bundle");
  }

  const oldRequestId = bundle.requestId;
  if (!oldRequestId) return err(409, "Bundle has no associated request to redirect from");
  if (targetRequestId === oldRequestId) {
    return err(400, "Target request must be different from the current request");
  }

  const [oldReqRes, targetReqRes] = await Promise.all([
    ddb.send(new GetCommand({ TableName: TABLES.REQUESTS, Key: { requestId: oldRequestId } })),
    ddb.send(new GetCommand({ TableName: TABLES.REQUESTS, Key: { requestId: targetRequestId } })),
  ]);

  const oldRequest = oldReqRes.Item;
  const targetRequest = targetReqRes.Item;
  if (!targetRequest) return err(404, "Target request not found");
  if (!["OPEN", "PARTIALLY_FULFILLED"].includes(targetRequest.status)) {
    return err(409, "Target request is not open for fulfillment");
  }
  if (targetRequest.itemType !== bundle.itemType) {
    return err(409, `Item type mismatch: bundle is ${bundle.itemType}, request needs ${targetRequest.itemType}`);
  }
  if ((targetRequest.qtyCommitted ?? 0) + bundle.quantity > targetRequest.qtyNeeded) {
    return err(409, "Target request does not have enough remaining capacity for this bundle");
  }

  const now = new Date().toISOString();
  const newOldQty = Math.max(0, (oldRequest?.qtyCommitted ?? 0) - bundle.quantity);
  const newOldStatus =
    oldRequest?.status === "CANCELLED"
      ? "CANCELLED"
      : newOldQty >= (oldRequest?.qtyNeeded ?? 0)
        ? "FULFILLED"
        : newOldQty > 0
          ? "PARTIALLY_FULFILLED"
          : "OPEN";
  const newTargetQtyCommitted = (targetRequest.qtyCommitted ?? 0) + bundle.quantity;
  const newTargetStatus = newTargetQtyCommitted >= targetRequest.qtyNeeded ? "FULFILLED" : "PARTIALLY_FULFILLED";
  const maxAllowed = targetRequest.qtyNeeded - bundle.quantity;

  try {
    await rawClient.send(
      new TransactWriteItemsCommand({
        TransactItems: [
          {
            Update: {
              TableName: TABLES.BUNDLES,
              Key: marshall({ bundleId }),
              UpdateExpression: "SET requestId = :newReq, needsReview = :false, updatedAt = :now",
              ConditionExpression: "#status IN (:claimed, :pickedUp) AND requestId = :oldReq",
              ExpressionAttributeNames: { "#status": "status" },
              ExpressionAttributeValues: marshall({
                ":newReq": targetRequestId,
                ":false": false,
                ":now": now,
                ":claimed": "CLAIMED",
                ":pickedUp": "PICKED_UP",
                ":oldReq": oldRequestId,
              }),
            },
          },
          {
            Update: {
              TableName: TABLES.REQUESTS,
              Key: marshall({ requestId: oldRequestId }),
              UpdateExpression: "SET qtyCommitted = qtyCommitted - :qty, #status = :newOldStatus, updatedAt = :now",
              ConditionExpression: "attribute_exists(requestId) AND qtyCommitted >= :qty",
              ExpressionAttributeNames: { "#status": "status" },
              ExpressionAttributeValues: marshall({
                ":qty": bundle.quantity,
                ":newOldStatus": newOldStatus,
                ":now": now,
              }),
            },
          },
          {
            Update: {
              TableName: TABLES.REQUESTS,
              Key: marshall({ requestId: targetRequestId }),
              UpdateExpression: "SET qtyCommitted = if_not_exists(qtyCommitted, :zero) + :qty, #status = :newStatus, updatedAt = :now",
              ConditionExpression: "attribute_exists(requestId) AND qtyCommitted <= :maxAllowed AND #status <> :cancelled",
              ExpressionAttributeNames: { "#status": "status" },
              ExpressionAttributeValues: marshall({
                ":zero": 0,
                ":qty": bundle.quantity,
                ":newStatus": newTargetStatus,
                ":maxAllowed": maxAllowed,
                ":cancelled": "CANCELLED",
                ":now": now,
              }),
            },
          },
        ],
      })
    );
  } catch (e) {
    if (e.name === "TransactionCanceledException") {
      return err(409, "Bundle redirection failed due to concurrent modification or capacity limits.");
    }
    throw e;
  }

  return ok({
    bundleId,
    oldRequestId,
    newRequestId: targetRequestId,
    status: bundle.status,
    needsReview: false,
    message: "Bundle redirected",
  });
});

export const myPickups = withErrorHandling(async (event) => {
  const volunteerId =
    event.requestContext?.authorizer?.jwt?.claims?.sub ?? event.queryStringParameters?.volunteerId;
  if (!volunteerId) return err(401, "Could not determine volunteer identity");

  const res = await ddb.send(
    new QueryCommand({
      TableName: TABLES.BUNDLES,
      IndexName: INDEXES.BUNDLES_BY_CLAIMED_BY,
      KeyConditionExpression: "claimedBy = :v",
      ExpressionAttributeValues: { ":v": volunteerId },
    })
  );

  return ok({ pickups: res.Items ?? [] });
});
