import mongoose from "mongoose";
import { config } from "./config.js";
import { seedCatalog } from "./catalog.js";
if (
  process.argv.includes("--production") &&
  (process.env.NODE_ENV !== "production" || !process.env.MONGODB_URI)
)
  throw Error(
    "Production seed requires NODE_ENV=production and explicit MONGODB_URI",
  );
try {
  await mongoose.connect(config.MONGODB_URI);
  if (process.argv.includes("--production")) {
    const hello = await mongoose.connection.db!.admin().command({ hello: 1 });
    if (
      !hello.isWritablePrimary ||
      (!hello.setName && hello.msg !== "isdbgrid")
    )
      throw Error("Production seed requires a writable replica set or cluster");
  }
  console.log(JSON.stringify(await seedCatalog()));
} finally {
  await mongoose.disconnect();
}
