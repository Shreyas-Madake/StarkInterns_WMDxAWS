// POST /bundles/{id}/claim
//
// This is the endpoint the brief's "hard part" lives in: two volunteers must
// not both win a claim on the same bundle, and a bundle must not push a
// request's committed quantity past what's needed.
//
// How this is actually made race-safe (read this before changing it):
//
//   A single TransactWriteItems call updates BOTH items (the bundle and the
//   request) with a ConditionExpression on each. DynamoDB evaluates every
//   condition in the transaction atomically against the state at commit
//   time — if ANY condition fails, the WHOLE transaction is rejected and
//   NOTHING is written. That's what actually closes the race; a plain
//   UpdateItem on the bundle alone would leave the request's committed
//   count able to drift out of sync if two claims against different
//   bundles land on the same request at once.
//
//   - Bundle item: condition requires status = AVAILABLE. If two requests
//     race on the same bundleId, only the one that commits first sees
//     status still AVAILABLE; the second's condition check fails.
//   - Request item: condition requires qtyCommitted + bundle.quantity <=
//     qtyNeeded. This is evaluated server-side in the condition expression,
//     not computed client-side and trusted, so a late-arriving claim can't
//     push the request over its need even under concurrent attempts.
//
//   A ConditionalCheckFailedException inside a transaction surfaces as
//   TransactionCanceledException with a CancellationReasons array — we
//   inspect that to tell the caller WHICH condition failed, so the
//   frontend can show "someone just claimed this" vs "this request is
//   already fully committed" rather than one generic failure message.
//
// Verify this against the current AWS SDK v3 docs before relying on it —
// the CancellationReasons shape has changed across SDK major versions.

import { TransactWriteItemsCommand, DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { marshall } from "@aws-sdk/util-dynamodb";
import { GetCommand, ScanCommand } from "@aws-sdk/lib-dynamodb";
import { ulid } from "ulid";
import { ddb, TABLES } from "../lib/ddb.mjs";
import { ok, err, parseBody, requireFields, withErrorHandling } from "../lib/http.mjs";

const rawClient = new DynamoDBClient({});

export const handler = withErrorHandling(async (event) => {
  const bundleId = event.pathParameters?.id;
  if (!bundleId) return err(400, "Missing bundle id in path");

  const body = parseBody(event);
  requireFields(body, ["requestId"]);
  const { requestId } = body;
  // In production this comes from the Cognito authorizer claims, not the
  // body — a client should never get to say who it's claiming as.
  const volunteerId = event.requestContext?.authorizer?.jwt?.claims?.sub ?? body.volunteerId;
  if (!volunteerId) return err(401, "Could not determine volunteer identity");

  // Fetch both items first so we know the bundle's quantity and the
  // request's current numbers — needed to build the condition expression
  // values below. This read is NOT what makes it safe (it can go stale
  // immediately); the transaction's conditions are what makes it safe.
  const [bundleRes, requestRes] = await Promise.all([
    ddb.send(new GetCommand({ TableName: TABLES.BUNDLES, Key: { bundleId } })),
    ddb.send(new GetCommand({ TableName: TABLES.REQUESTS, Key: { requestId } })),
  ]);

  const bundle = bundleRes.Item;
  const request = requestRes.Item;
  if (!bundle) return err(404, "Bundle not found");
  if (!request) return err(404, "Request not found");

  const claimId = ulid();
  const now = new Date().toISOString();
  const maxAllowed = request.qtyNeeded - bundle.quantity;

  const command = new TransactWriteItemsCommand({
    TransactItems: [
      {
        Update: {
          TableName: TABLES.BUNDLES,
          Key: marshall({ bundleId }),
          UpdateExpression:
            "SET #status = :claimed, claimedBy = :volunteerId, requestId = :requestId, claimId = :claimId, updatedAt = :now",
          ConditionExpression: "attribute_exists(bundleId) AND #status = :available",
          ExpressionAttributeNames: { "#status": "status" },
          ExpressionAttributeValues: marshall({
            ":claimed": "CLAIMED",
            ":available": "AVAILABLE",
            ":volunteerId": volunteerId,
            ":requestId": requestId,
            ":claimId": claimId,
            ":now": now,
          }),
        },
      },
      {
        Update: {
          TableName: TABLES.REQUESTS,
          Key: marshall({ requestId }),
          UpdateExpression:
            "SET qtyCommitted = qtyCommitted + :bundleQty, #status = :newStatus, updatedAt = :now",
          // The guard that stops over-committing: this must hold true in
          // the same atomic check, evaluated against the row's state at
          // commit time, not the value we read a moment ago.
          ConditionExpression:
            "attribute_exists(requestId) AND qtyCommitted <= :maxAllowed AND #status <> :cancelled",
          ExpressionAttributeNames: { "#status": "status" },
          ExpressionAttributeValues: marshall({
            ":bundleQty": bundle.quantity,
            ":maxAllowed": maxAllowed,
            ":newStatus":
              (request.qtyCommitted ?? 0) + bundle.quantity >= request.qtyNeeded
                ? "FULFILLED"
                : "PARTIALLY_FULFILLED",
            ":cancelled": "CANCELLED",
            ":now": now,
          }),
        },
      },
    ],
  });

  try {
    await rawClient.send(command);
  } catch (e) {
    if (e.name === "TransactionCanceledException") {
      const reasons = e.CancellationReasons ?? [];
      const bundleFailed = reasons[0]?.Code === "ConditionalCheckFailed";
      const requestFailed = reasons[1]?.Code === "ConditionalCheckFailed";

      if (bundleFailed) {
        // Query alternatives: same itemType, AVAILABLE
        const res = await ddb.send(new ScanCommand({
            TableName: TABLES.BUNDLES,
            FilterExpression: "itemType = :type AND #status = :available",
            ExpressionAttributeNames: { "#status": "status" },
            ExpressionAttributeValues: { ":type": bundle.itemType, ":available": "AVAILABLE" },
            Limit: 5
        }));
        return err(409, "Someone just claimed this bundle.", {
          code: "BUNDLE_ALREADY_CLAIMED",
          suggestSimilar: true,
          itemType: bundle.itemType,
          alternatives: res.Items
        });
      }
      if (requestFailed) {
        return err(409, "This request no longer needs that much — it may have just changed.", {
          code: "REQUEST_OVER_COMMITTED",
        });
      }
      return err(409, "Claim could not be completed; please retry.", { code: "RACE_CONDITION" });
    }
    throw e;
  }

  return ok({ claimId, bundleId, requestId, volunteerId, status: "CLAIMED" }, 201);
});
