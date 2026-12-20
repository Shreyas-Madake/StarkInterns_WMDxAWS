// GET /requests
// POST /requests          (shelter creates a request)
// PUT  /requests/{id}     (shelter edits a request -> triggers needs-change flagging)
import { ulid } from "ulid";
import {
  ScanCommand,
  QueryCommand,
  PutCommand,
  GetCommand,
  UpdateCommand,
} from "@aws-sdk/lib-dynamodb";
import { ddb, TABLES, INDEXES } from "../lib/ddb.mjs";
import { ok, err, parseBody, requireFields, withErrorHandling } from "../lib/http.mjs";
import { flagAffectedBundles } from "../lib/needsChange.mjs";

export const list = withErrorHandling(async (event) => {
  const shelterId = event.queryStringParameters?.shelterId;

  if (shelterId) {
    const res = await ddb.send(
      new QueryCommand({
        TableName: TABLES.REQUESTS,
        IndexName: INDEXES.REQUESTS_BY_SHELTER,
        KeyConditionExpression: "shelterId = :s",
        ExpressionAttributeValues: { ":s": shelterId },
      })
    );
    return ok({ requests: res.Items ?? [] });
  }

  const res = await ddb.send(new ScanCommand({ TableName: TABLES.REQUESTS }));
  return ok({ requests: res.Items ?? [] });
});

export const create = withErrorHandling(async (event) => {
  const body = parseBody(event);
  requireFields(body, ["shelterId", "itemType", "qtyNeeded"]);

  if (typeof body.qtyNeeded !== "number" || body.qtyNeeded <= 0) {
    return err(400, "qtyNeeded must be a positive number");
  }

  const requestId = ulid();
  const now = new Date().toISOString();

  const request = {
    requestId,
    shelterId: body.shelterId,
    itemType: body.itemType,
    qtyNeeded: body.qtyNeeded,
    qtyCommitted: 0,
    urgency: body.urgency ?? "NORMAL", // LOW | NORMAL | HIGH
    status: "OPEN",
    version: 1,
    createdAt: now,
    updatedAt: now,
  };

  await ddb.send(
    new PutCommand({
      TableName: TABLES.REQUESTS,
      Item: request,
      ConditionExpression: "attribute_not_exists(requestId)",
    })
  );

  return ok({ request }, 201);
});

// Editing a request is the second half of the brief's hard part: a shelter
// can change qtyNeeded (or cancel) while a volunteer is already mid-route.
// We don't try to silently reconcile this — we flag every bundle already
// claimed/picked-up against this request so the *volunteer* decides what
// happens next (continue / redirect / release). See lib/needsChange.mjs.
export const update = withErrorHandling(async (event) => {
  const requestId = event.pathParameters?.id;
  if (!requestId) return err(400, "Missing request id in path");

  const body = parseBody(event);
  const existing = await ddb.send(new GetCommand({ TableName: TABLES.REQUESTS, Key: { requestId } }));
  if (!existing.Item) return err(404, "Request not found");

  const now = new Date().toISOString();
  const updates = [];
  const names = {};
  const values = { ":now": now, ":expectedVersion": existing.Item.version };

  if (body.qtyNeeded !== undefined) {
    if (typeof body.qtyNeeded !== "number" || body.qtyNeeded < 0) {
      return err(400, "qtyNeeded must be a non-negative number");
    }
    updates.push("qtyNeeded = :qtyNeeded");
    values[":qtyNeeded"] = body.qtyNeeded;

    if (body.status === undefined && existing.Item.status !== "CANCELLED") {
      const committed = existing.Item.qtyCommitted ?? 0;
      const derivedStatus =
        committed >= body.qtyNeeded
          ? "FULFILLED"
          : committed > 0
            ? "PARTIALLY_FULFILLED"
            : "OPEN";
      updates.push("#status = :derivedStatus");
      names["#status"] = "status";
      values[":derivedStatus"] = derivedStatus;
    }
  }
  if (body.urgency !== undefined) {
    updates.push("urgency = :urgency");
    values[":urgency"] = body.urgency;
  }
  if (body.status !== undefined) {
    updates.push("#status = :status");
    names["#status"] = "status";
    values[":status"] = body.status;
  }

  if (updates.length === 0) return err(400, "No updatable fields provided");

  updates.push("version = version + :one", "updatedAt = :now");
  values[":one"] = 1;

  const result = await ddb.send(
    new UpdateCommand({
      TableName: TABLES.REQUESTS,
      Key: { requestId },
      UpdateExpression: `SET ${updates.join(", ")}`,
      ConditionExpression: "version = :expectedVersion",
      ExpressionAttributeNames: Object.keys(names).length ? names : undefined,
      ExpressionAttributeValues: values,
      ReturnValues: "ALL_NEW",
    })
  ).catch((e) => {
    if (e.name === "ConditionalCheckFailedException") {
      throw Object.assign(
        new Error("Request was modified concurrently — reload and retry."),
        { httpStatus: 409 }
      );
    }
    throw e;
  });

  const updatedRequest = result.Attributes;
  const overCommittedBy = Math.max(0, (updatedRequest.qtyCommitted ?? 0) - updatedRequest.qtyNeeded);

  // Flag every bundle claimed/picked-up against this request so affected
  // volunteers see a banner on their next poll (section 4.4 of the plan).
  const flagged = await flagAffectedBundles({ requestId, updatedRequest });

  return ok({ request: updatedRequest, flaggedBundleIds: flagged, overCommittedBy });
});
