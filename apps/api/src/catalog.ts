import { isDeepStrictEqual } from "node:util";
import assert from "node:assert/strict";
import type { Model } from "mongoose";
import { Restaurant, Dish } from "./models.js";
import { loadDataset } from "./dataset.js";

async function sync<T extends { id: string }>(model: Model<T>, rows: T[]) {
  await model.init();
  const read = () =>
    model
      .find({}, { _id: 0, __v: 0, createdAt: 0, updatedAt: 0 })
      .sort({ id: 1 })
      .lean<T[]>()
      .exec();
  const current = new Map((await read()).map((row) => [row.id, row]));
  const changed = rows.filter(
    (row) => !isDeepStrictEqual(current.get(row.id), row),
  );
  if (changed.length)
    await model.bulkWrite(
      changed.map((row) => ({
        updateOne: {
          filter: { id: row.id },
          update: { $set: row },
          upsert: true,
        },
      })),
    );
  assert.deepEqual(
    await read(),
    rows,
    model.modelName + " verification failed",
  );
  return { verified: rows.length, written: changed.length };
}
export async function seedCatalog() {
  const { restaurants, dishes } = loadDataset();
  return {
    restaurants: await sync(Restaurant, restaurants),
    dishes: await sync(Dish, dishes),
  };
}
