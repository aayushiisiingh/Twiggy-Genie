import { Router, type Request } from "express";
import { noParams } from "@twiggy/shared";
import { authenticated } from "./auth.js";
import { confirmationFor, type Identity } from "./ownership.js";
import { search } from "./discovery.js";
import { editCart, viewCart, previewOrder, placeOrder } from "./checkout.js";
import { history, track, cancel } from "./orders.js";
import { reject } from "./safety.js";

import { subscribe } from "./tracking.js";
import { picks, addPick } from "./picks.js";
export const commerce = Router();
commerce.get("/orders/:id/events", subscribe);
commerce.get(
  "/picks",
  authenticated(async (user, _req, res) => {
    res.json(await picks(user));
  }),
);
commerce.post(
  "/picks",
  authenticated(async (user, req, res) => {
    res.json(await addPick(user, req.body));
  }),
);
function run(
  fn: (user: Identity, req: Request) => Promise<unknown>,
  query = false,
) {
  return authenticated(async (user, req, res) => {
    if (!query) noParams.parse(req.query);
    res.json(await fn(user, req));
  }, true);
}
commerce.get(
  "/restaurants",
  run((u, r) => search(u, r.query), true),
);
commerce.get(
  "/restaurants/:id/menu",
  run((u, r) => search(u, r.query, String(r.params.id)), true),
);
commerce.get(
  "/cart",
  run((u) => viewCart(u)),
);
commerce.patch(
  "/cart",
  run((u, r) => editCart(u, r.body)),
);
commerce.post(
  "/orders/preview",
  run((u, r) => previewOrder(u, r.body)),
);
commerce.post(
  "/orders",
  run((u, r) => placeOrder(u, r.body)),
);
commerce.get(
  "/orders",
  run((u, r) => history(u, r.query), true),
);
commerce.get(
  "/orders/:id",
  run((u, r) => track(u, String(r.params.id))),
);
commerce.post(
  "/orders/:id/cancel",
  run((u, r) => {
    noParams.parse(r.body);
    return cancel(u, String(r.params.id));
  }),
);
commerce.get(
  "/confirmations/:id",
  run(async (u, r) => {
    const id = String(r.params.id);
    const c = (await confirmationFor(u, id)) ?? reject("NOT_FOUND", 404);
    return { confirmationId: id, total: c.total, expiresAt: c.expiresAt };
  }),
);
